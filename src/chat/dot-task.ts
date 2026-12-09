// Sends one task to ChatGPT's Dot and waits until Dot has finished it.
// Dot is one ongoing thread that never starts a new chat. It posts on its own,
// and it may answer "On it." first and the full answer many minutes later.
//
// A task is done when all of these hold:
//   a) our message is in Dot's room, with a new id and our prompt in it,
//   b) Dot's live status turned "in_progress" after we sent, and then
//      "completed" after that,
//   c) at least one Dot message is after ours.
// "Done" means Dot went idle after our message. Dot's own posts in that window
// can be in the answer.

import { setTimeout } from "node:timers/promises";
import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { createAnswer, type DotAnswer } from "@/chat/dot-answer.ts";
import { isPromptShown } from "@/chat/shown-prompt.ts";
import { pickErrorReason } from "@/common/error-reason.ts";
import { removeTerminalControls } from "@/common/terminal-controls.ts";
import type { ReplyClock } from "@/common/wait-clock.ts";
import { chatgpt } from "@/providers/chatgpt/chatgpt-provider.ts";
import {
  DOT_SOCKET_HOST,
  type DotLiveTurn,
  type DotTurnStatus,
  parseDotLiveFrame,
} from "@/providers/chatgpt/dot-live-state.ts";
import {
  type DotRoom,
  type DotRoomMessage,
  findDotRoom,
  isDotSignedOutError,
  listRoomMessages,
} from "@/providers/chatgpt/dot-room.ts";
import {
  DOT_COMPOSER_SELECTOR,
  DOT_SEND_SELECTOR,
  getDotPageId,
  isHumanCheckShown,
} from "@/providers/chatgpt/dot-thread.ts";

const DOT_PAGE_ADDRESS = "https://chatgpt.com/dots/";
// Dot's id as the sidebar gives it: letters, digits, - _ and ~, up to 100.
// Anything else is not put into an address.
const dotPageIdPattern = /^[A-Za-z0-9_~-]{1,100}$/;
const DOT_SIDEBAR_WAIT_MILLISECONDS = 10_000;
const DOT_COMPOSER_WAIT_MILLISECONDS = 20_000;
const DOT_POLL_MILLISECONDS = 1_000;

export const defaultDotTaskTimeoutMilliseconds = 60 * 60_000;
const OUR_MESSAGE_WAIT_MILLISECONDS = 30_000;
const SEND_CHECK_WAIT_MILLISECONDS = 10_000;
const WAIT_POLL_MILLISECONDS = 2_000;
// The page's socket sends frames all the time while it works. Silence this
// long means the socket is dead, and a reload makes the page subscribe again.
const SILENT_SOCKET_MILLISECONDS = 3 * 60_000;
const largestReloadCount = 3;
// Frames flow but none of them is a live status: the site changed its format.
const NO_LIVE_STATUS_MILLISECONDS = 10 * 60_000;
// After a reload the "in_progress" frame may have been missed. A "completed"
// is then accepted only when Dot's newest message is this old.
const MISSED_START_GRACE_MILLISECONDS = 60_000;
const MESSAGE_CHECK_MILLISECONDS = 10_000;
const IDLE_WAIT_MILLISECONDS = 10 * 60_000;
const largestStableReadCount = 6;
const largestAnswerPageCount = 20;
const largestListRetryCount = 3;
const LIST_RETRY_MILLISECONDS = 5_000;

export const sendNotConfirmedError =
  "The task was not confirmed in Dot's room. It may or may not have reached Dot, so it was not sent again.";

// What the page's websocket said about Dot's turn, as the changes of the
// status only. A number counts every live status heard, so "after we sent" is
// a number that is higher than the one at the moment of sending.
export interface DotStatusChange {
  sequence: number;
  turnStatus: DotTurnStatus;
}

const largestChangeCount = 1_000;

// Listens to the page's websocket for the live status of Dot's room. Frames
// of any kind prove the socket is alive. Only live status frames change the
// status.
export class DotLiveWatcher {
  private readonly tab: ChromeTab;
  private readonly roomId: string;
  private readonly clock: ReplyClock;
  private stopListening: (() => void) | null = null;
  sequence = 0;
  frameCount = 0;
  lastFrameAt: number;
  latestTurn: DotLiveTurn | null = null;
  readonly changes: DotStatusChange[] = [];

  constructor(tab: ChromeTab, roomId: string, clock: ReplyClock) {
    this.tab = tab;
    this.roomId = roomId;
    this.clock = clock;
    this.lastFrameAt = clock.now();
  }

  // Call it before the page opens its sockets.
  start(): void {
    const tab = this.tab;

    if (tab.onWebSocketFrame == null) {
      throw new Error("This Chrome tab cannot listen to Dot's websocket.");
    }

    const watcher = this;

    this.lastFrameAt = this.clock.now();
    this.stopListening = tab.onWebSocketFrame(
      DOT_SOCKET_HOST,
      function hearFrame(frame) {
        watcher.hearFrame(frame);
      },
    );
  }

  stop(): void {
    if (this.stopListening == null) return;

    this.stopListening();
    this.stopListening = null;
  }

  // A reload opens new sockets, so the listener is made again before it.
  restart(): void {
    this.stop();
    this.start();
  }

  private hearFrame(frame: Parameters<typeof parseDotLiveFrame>[0]): void {
    this.lastFrameAt = this.clock.now();
    this.frameCount += 1;

    const liveTurn = parseDotLiveFrame(frame, this.roomId);

    if (liveTurn == null) return;

    this.sequence += 1;
    this.latestTurn = liveTurn;

    const lastChange = this.changes[this.changes.length - 1];
    const isNewStatus =
      lastChange == null || lastChange.turnStatus != liveTurn.turnStatus;

    if (isNewStatus == false) return;

    this.changes.push({
      sequence: this.sequence,
      turnStatus: liveTurn.turnStatus,
    });

    if (this.changes.length > largestChangeCount) this.changes.shift();
  }
}

export interface DotSession {
  tab: ChromeTab;
  room: DotRoom;
  pageUrl: string;
  watcher: DotLiveWatcher;
  // Runs the typing and the click while no other call uses the shared tab.
  sendInLane(sendWork: () => Promise<void>): Promise<void>;
}

export interface DotRunSettings {
  clock: ReplyClock;
  timeoutMs: number;
}

// What the runner saves at the two moments that matter for a double send.
export interface DotTaskSteps {
  // Called right before anything is typed. The runner saves "sending" here.
  beforeSend(): Promise<void>;
  // Called once our message is in Dot's room.
  afterOurMessage(ourMessageId: string): Promise<void>;
}

export type DotTaskEnding =
  | { kind: "done"; answer: DotAnswer }
  | { kind: "failed"; error: string };

// Opens Dot in a tab of its own, so the tab the user has open is never moved.
// The socket listener starts before the page opens, or the first live status
// would be missed.
export async function openDotSession(
  browser: AttachedChrome,
  sendInLane: DotSession["sendInLane"],
  clock: ReplyClock,
): Promise<DotSession> {
  const tab = await browser.openSeparatePage(chatgpt.homeUrl);

  try {
    const dotPageId = await waitForDotPageId(tab);
    const room = await findDotRoom(tab, dotPageId);
    const pageUrl = `${DOT_PAGE_ADDRESS}${dotPageId}`;
    const watcher = new DotLiveWatcher(tab, room.roomId, clock);

    watcher.start();

    await tab.goto(pageUrl);

    const isOnDotPage = tab.url().startsWith(DOT_PAGE_ADDRESS);

    if (isOnDotPage == false) {
      watcher.stop();
      throw new Error("ChatGPT did not open Dot's page. Nothing was sent.");
    }

    await waitForDotComposer(tab, clock);

    return { tab, room, pageUrl, watcher, sendInLane };
  } catch (error: unknown) {
    await tab.close();
    throw error;
  }
}

export async function closeDotSession(session: DotSession): Promise<void> {
  session.watcher.stop();

  try {
    await session.tab.close();
  } catch {
    // The tab may be gone already, as when Chrome closed.
  }
}

export async function waitForDotPageId(
  page: ChromeTab,
  waitMilliseconds: number = DOT_SIDEBAR_WAIT_MILLISECONDS,
): Promise<string> {
  const deadline = Date.now() + waitMilliseconds;

  while (Date.now() < deadline) {
    const dotPageId = await page.evaluate(getDotPageId);
    const hasDotPageId = dotPageIdPattern.test(dotPageId);

    if (hasDotPageId) return dotPageId;

    await setTimeout(DOT_POLL_MILLISECONDS);
  }

  await requireNoHumanCheck(page);

  const isSignedIn = await chatgpt.isSignedIn(page);

  if (isSignedIn == false) {
    throw new Error(
      "ChatGPT is not signed in. Sign in once in the bridge Chrome.",
    );
  }

  throw new Error(
    "This ChatGPT account has no Dot. Dot is for Pro accounts and is not offered in the EEA, Switzerland or the UK.",
  );
}

async function waitForDotComposer(
  page: ChromeTab,
  clock: ReplyClock,
): Promise<void> {
  const deadline = clock.now() + DOT_COMPOSER_WAIT_MILLISECONDS;

  while (clock.now() < deadline) {
    const composerCount = await page.count(DOT_COMPOSER_SELECTOR);
    const hasComposer = composerCount > 0;

    if (hasComposer) return;

    await clock.pause(DOT_POLL_MILLISECONDS);
  }

  await requireNoHumanCheck(page);

  throw new Error("Dot's page did not show a message box. Nothing was sent.");
}

// The bridge never tries to pass a human check. The queue stops, and a person
// passes the check in the bridge Chrome.
async function requireNoHumanCheck(page: ChromeTab): Promise<void> {
  const isCheckShown = await page.evaluate(isHumanCheckShown);

  if (isCheckShown) {
    throw new Error(
      "ChatGPT asks for a human check. Pass it in the bridge Chrome, then run bridge dot resume.",
    );
  }
}

// Waits until Dot's live status says its turn is over, so a task is never sent
// while Dot works on something else. "unknown" means no status was heard.
export async function waitUntilDotIdle(
  session: DotSession,
  clock: ReplyClock,
): Promise<"idle" | "busy" | "unknown"> {
  const startedAt = clock.now();
  const deadline = startedAt + IDLE_WAIT_MILLISECONDS;
  let reloadCount = 0;

  while (clock.now() < deadline) {
    const latestTurn = session.watcher.latestTurn;
    const hasLiveTurn = latestTurn != null;

    if (hasLiveTurn && isTurnOver(latestTurn)) return "idle";

    const silentFor = clock.now() - session.watcher.lastFrameAt;
    const isSocketSilent = silentFor >= SILENT_SOCKET_MILLISECONDS;
    const canReload = reloadCount < largestReloadCount;

    if (isSocketSilent && canReload) {
      reloadCount += 1;
      await reloadDotPage(session);
    }

    await clock.pause(WAIT_POLL_MILLISECONDS);
  }

  if (session.watcher.latestTurn == null) return "unknown";

  return "busy";
}

function isTurnOver(liveTurn: DotLiveTurn): boolean {
  const isCompleted = liveTurn.turnStatus == "completed";
  const isStillActive = liveTurn.isActive == true;

  return isCompleted && isStillActive == false;
}

async function reloadDotPage(session: DotSession): Promise<void> {
  session.watcher.restart();
  await session.tab.goto(session.pageUrl);
}

// Types the prompt into Dot's message box and presses Send. Nothing here says
// whether Dot took it. The room does.
async function sendDotPrompt(page: ChromeTab, prompt: string): Promise<void> {
  if (page.bringToFront != null) await page.bringToFront();

  const didFill = await page.fill([DOT_COMPOSER_SELECTOR], prompt);

  if (didFill == false) {
    throw new Error("Could not type into Dot's message box.");
  }

  const didSend = await page.clickFirst([DOT_SEND_SELECTOR]);

  if (didSend == false) {
    throw new Error("Could not press Dot's Send button.");
  }
}

// Sends one prompt and waits for Dot to finish. It never sends the prompt a
// second time: when the send is not confirmed, the task fails.
export async function runDotTask(
  session: DotSession,
  prompt: string,
  steps: DotTaskSteps,
  settings: DotRunSettings,
): Promise<DotTaskEnding> {
  const earlierMessages = await listMessagesWithRetry(
    session,
    { maxPages: 1 },
    settings.clock,
  );
  const earlierIds = new Set<string>();

  for (const earlierMessage of earlierMessages) {
    earlierIds.add(earlierMessage.id);
  }

  const sentSequence = session.watcher.sequence;
  const sentAt = settings.clock.now();

  await steps.beforeSend();

  // A send that throws may still have reached Dot, so the room decides.
  let hasSendFailed = false;

  try {
    await session.sendInLane(function typeAndSend() {
      return sendDotPrompt(session.tab, prompt);
    });
  } catch (error: unknown) {
    if (isDotSignedOutError(error)) throw error;

    hasSendFailed = true;
  }

  let ourMessageWait = OUR_MESSAGE_WAIT_MILLISECONDS;

  if (hasSendFailed) ourMessageWait = SEND_CHECK_WAIT_MILLISECONDS;

  const ourMessage = await waitForOurMessage(
    session,
    earlierIds,
    prompt,
    ourMessageWait,
    settings.clock,
  );

  if (ourMessage == null) {
    return { kind: "failed", error: sendNotConfirmedError };
  }

  await steps.afterOurMessage(ourMessage.id);

  return await waitForDotTurnEnd(
    session,
    {
      ourMessageId: ourMessage.id,
      sentSequence,
      sentAt,
      mayMissStart: false,
    },
    settings,
  );
}

// Keeps watching a task that was already working when the hold restarted.
// Its message is found by id, or by its prompt and the time it was sent.
export async function watchDotTask(
  session: DotSession,
  prompt: string,
  knownMessage: { ourMessageId?: string; sentAt?: number },
  settings: DotRunSettings,
): Promise<DotTaskEnding> {
  const messages = await listMessagesWithRetry(
    session,
    { maxPages: 3 },
    settings.clock,
  );
  const ourMessage = messages.find(function isOurSentMessage(message) {
    if (message.isOurs == false) return false;

    if (knownMessage.ourMessageId != null) {
      return message.id == knownMessage.ourMessageId;
    }

    // A message made well before the send is an older one with the same words.
    const sentAt = knownMessage.sentAt ?? 0;
    const wasMadeAfterSend = message.createdAt >= sentAt - 120_000;

    return wasMadeAfterSend && isPromptShown(message.words, prompt);
  });

  if (ourMessage == null) {
    return {
      kind: "failed",
      error:
        "The Chrome hold restarted and could not find this task's message in Dot's room.",
    };
  }

  return await waitForDotTurnEnd(
    session,
    {
      ourMessageId: ourMessage.id,
      sentSequence: session.watcher.sequence,
      sentAt: settings.clock.now(),
      mayMissStart: true,
    },
    settings,
  );
}

// Our message is the first of our messages that was not in the room before we
// sent and that shows the prompt.
async function waitForOurMessage(
  session: DotSession,
  earlierIds: ReadonlySet<string>,
  prompt: string,
  waitMilliseconds: number,
  clock: ReplyClock,
): Promise<DotRoomMessage | null> {
  const deadline = clock.now() + waitMilliseconds;

  while (true) {
    const messages = await listMessagesWithRetry(
      session,
      { maxPages: 1 },
      clock,
    );
    const ourMessage = messages.find(function isNewPromptOfOurs(message) {
      if (message.isOurs == false) return false;
      if (earlierIds.has(message.id)) return false;

      return isPromptShown(message.words, prompt);
    });

    if (ourMessage != null) return ourMessage;

    const isWaitOver = clock.now() >= deadline;

    if (isWaitOver) return null;

    await clock.pause(WAIT_POLL_MILLISECONDS);
  }
}

interface DotWatchedMessage {
  ourMessageId: string;
  // The count of live statuses heard when the prompt was sent.
  sentSequence: number;
  sentAt: number;
  // True after a restart or reload, when the "in_progress" frame can be missed.
  mayMissStart: boolean;
}

async function waitForDotTurnEnd(
  session: DotSession,
  watched: DotWatchedMessage,
  settings: DotRunSettings,
): Promise<DotTaskEnding> {
  const clock = settings.clock;
  const deadline = clock.now() + settings.timeoutMs;
  const watcher = session.watcher;
  let reloadCount = 0;
  let mayMissStart = watched.mayMissStart;
  let nextMessageCheckAt = 0;
  const framesAtStart = watcher.frameCount;

  while (true) {
    const isOutOfTime = clock.now() >= deadline;

    if (isOutOfTime) {
      return {
        kind: "failed",
        error: `Dot did not finish within ${Math.round(settings.timeoutMs / 60_000)} minutes. The task was not sent again.`,
      };
    }

    const silentFor = clock.now() - watcher.lastFrameAt;
    const isSocketSilent = silentFor >= SILENT_SOCKET_MILLISECONDS;

    if (isSocketSilent) {
      const hasReloadedTooOften = reloadCount >= largestReloadCount;

      if (hasReloadedTooOften) {
        return {
          kind: "failed",
          error:
            "Dot's live updates stopped and a reload did not bring them back.",
        };
      }

      reloadCount += 1;
      mayMissStart = true;
      await reloadDotPage(session);
    }

    const hasHeardNoStatus =
      watcher.sequence == watched.sentSequence &&
      watcher.frameCount > framesAtStart;
    const noStatusFor = clock.now() - watched.sentAt;
    const isStatusMissingTooLong =
      hasHeardNoStatus && noStatusFor >= NO_LIVE_STATUS_MILLISECONDS;

    if (isStatusMissingTooLong) {
      return {
        kind: "failed",
        error:
          "Dot's live updates look different from what the bridge knows, so it cannot tell when Dot is done.",
      };
    }

    const turnEnding = findTurnEnding(
      watcher,
      watched.sentSequence,
      mayMissStart,
    );
    const mustCheckMessages =
      turnEnding != "working" && clock.now() >= nextMessageCheckAt;

    if (mustCheckMessages) {
      nextMessageCheckAt = clock.now() + MESSAGE_CHECK_MILLISECONDS;

      const answer = await readAnswerIfFinished(
        session,
        watched,
        turnEnding,
        settings,
      );

      if (answer != null) return { kind: "done", answer };
    }

    await clock.pause(WAIT_POLL_MILLISECONDS);
  }
}

// "ended": Dot's status went "in_progress" after the send and then "completed".
// "maybe-ended": the start was missed, so the newest "completed" counts only
// when the messages show Dot has been quiet for a while.
// "working": no end yet.
export type DotTurnEnding = "ended" | "maybe-ended" | "working";

export function findTurnEnding(
  watcher: Pick<DotLiveWatcher, "changes" | "sequence" | "latestTurn">,
  sentSequence: number,
  mayMissStart: boolean,
): DotTurnEnding {
  const changesAfterSend = watcher.changes.filter(function isAfterSend(change) {
    return change.sequence > sentSequence;
  });
  const startIndex = changesAfterSend.findIndex(function isStart(change) {
    return change.turnStatus == "in_progress";
  });
  const hasStarted = startIndex != -1;

  if (hasStarted) {
    const laterChanges = changesAfterSend.slice(startIndex + 1);
    const hasCompleted = laterChanges.some(function isCompleted(change) {
      return change.turnStatus == "completed";
    });

    if (hasCompleted) return "ended";

    return "working";
  }

  const latestTurn = watcher.latestTurn;
  const isLatestOver = latestTurn != null && isTurnOver(latestTurn);
  const hasHeardStatusAfterSend = watcher.sequence > sentSequence;
  const canAcceptMissedStart =
    mayMissStart && isLatestOver && hasHeardStatusAfterSend;

  if (canAcceptMissedStart) return "maybe-ended";

  return "working";
}

// Reads the room after Dot's status says the turn is over. The answer is
// returned only when a Dot message is after ours, and, for a missed start,
// when Dot's newest message is old enough.
async function readAnswerIfFinished(
  session: DotSession,
  watched: DotWatchedMessage,
  turnEnding: DotTurnEnding,
  settings: DotRunSettings,
): Promise<DotAnswer | null> {
  const dotMessages = await readStableDotMessages(
    session,
    watched.ourMessageId,
    settings.clock,
  );
  const newestDotMessage = dotMessages[dotMessages.length - 1];

  if (newestDotMessage == null) return null;

  if (turnEnding == "maybe-ended") {
    const newestAge = settings.clock.now() - newestDotMessage.createdAt;
    const isNewestRecent = newestAge < MISSED_START_GRACE_MILLISECONDS;

    if (isNewestRecent) return null;
  }

  return createAnswer(dotMessages, session.pageUrl);
}

// The status frame and the message list are two channels, so the last bubble
// can be missing from the first read. The list is read again until two reads
// are the same. It pages back until our message is found.
async function readStableDotMessages(
  session: DotSession,
  ourMessageId: string,
  clock: ReplyClock,
): Promise<DotRoomMessage[]> {
  let previousKey: string | null = null;
  let dotMessages: DotRoomMessage[] = [];

  for (
    let readNumber = 0;
    readNumber < largestStableReadCount;
    readNumber += 1
  ) {
    const messages = await listMessagesWithRetry(
      session,
      { untilMessageId: ourMessageId, maxPages: largestAnswerPageCount },
      clock,
    );
    const ourIndex = messages.findIndex(function isOurMessage(message) {
      return message.id == ourMessageId;
    });

    if (ourIndex == -1) {
      throw new Error("Our message was not found in Dot's room.");
    }

    dotMessages = messages.slice(ourIndex + 1).filter(isFromDot);

    const readKey = dotMessages
      .map(function describeMessage(message) {
        return `${message.id}:${message.words}`;
      })
      .join("\n");
    const isSameAsBefore = readKey == previousKey;

    if (isSameAsBefore) return dotMessages;

    previousKey = readKey;

    await clock.pause(WAIT_POLL_MILLISECONDS);
  }

  return dotMessages;
}

function isFromDot(message: DotRoomMessage): boolean {
  return message.isOurs == false;
}

// A read that fails is tried again a few times, because a busy page or a short
// outage must not fail a task that is working. A signed-out page is not retried.
async function listMessagesWithRetry(
  session: DotSession,
  lookback: { untilMessageId?: string; maxPages: number },
  clock: ReplyClock,
): Promise<DotRoomMessage[]> {
  let attemptNumber = 0;

  while (true) {
    attemptNumber += 1;

    try {
      return await listRoomMessages(session.tab, session.room, lookback);
    } catch (error: unknown) {
      const isSignedOut = isDotSignedOutError(error);
      const hasTriedEnough = attemptNumber >= largestListRetryCount;

      if (isSignedOut || hasTriedEnough) throw error;

      await clock.pause(LIST_RETRY_MILLISECONDS);
    }
  }
}

// The words a task's error keeps. They never hold the prompt or an answer.
export function pickTaskError(error: unknown): string {
  return removeTerminalControls(pickErrorReason(error)).slice(0, 300);
}
