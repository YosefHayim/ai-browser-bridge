// Sends one task to ChatGPT's Dot and waits until Dot has finished it.
// Dot is one ongoing thread that never starts a new chat. It posts on its own,
// and it may answer "On it." first and the full answer many minutes later.
//
// Dot's page tells two things over its websocket: a live status of the turn,
// and a heartbeat every couple of seconds for as long as Dot works. While Dot
// is idle the page only cycles between an "attaching" status and a live error.
//
// A task is done when all of these hold:
//   a) our message is in Dot's room, with a new id and our prompt in it,
//   b) we saw Dot work after we sent: a heartbeat, or a status "in_progress",
//   c) at least one Dot message is after ours,
//   d) either the status turned "completed" after the working signal, or no
//      heartbeat came for a minute and the latest status is not "in_progress".
// "Done" means Dot went idle after our message. Dot's own posts in that window
// can be in the answer.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { isPromptShown } from "@/chat/shown-prompt.ts";
import type { ReplyClock } from "@/common/wait-clock.ts";
import {
  type DotRoomMessage,
  isDotSignedOutError,
} from "@/providers/chatgpt/dot-room.ts";
import {
  DOT_COMPOSER_SELECTOR,
  DOT_SEND_SELECTOR,
} from "@/providers/chatgpt/dot-thread.ts";
import {
  type DotSession,
  listMessagesWithRetry,
  WAIT_POLL_MILLISECONDS,
} from "./session.ts";
import {
  type DotRunSettings,
  type DotTaskEnding,
  waitForDotTurnEnd,
} from "./turn-end.ts";

export const defaultDotTaskTimeoutMilliseconds = 60 * 60_000;
const OUR_MESSAGE_WAIT_MILLISECONDS = 30_000;
const SEND_CHECK_WAIT_MILLISECONDS = 10_000;

export const sendNotConfirmedError =
  "The task was not confirmed in Dot's room. It may or may not have reached Dot, so it was not sent again.";

// What the runner saves at the two moments that matter for a double send.
export interface DotTaskSteps {
  // Called right before anything is typed. The runner saves "sending" here.
  beforeSend(): Promise<void>;
  // Called once our message is in Dot's room.
  afterOurMessage(ourMessageId: string): Promise<void>;
}

// Types the prompt into Dot's message box and presses Send. Nothing here says
// whether Dot took it. The room does.
async function sendDotPrompt(page: ChromeTab, prompt: string): Promise<void> {
  if (page.bringToFront != null) {
    await page.bringToFront();
  }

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
  const earlierIds = await listEarlierMessageIds(session, settings.clock);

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
    if (isDotSignedOutError(error)) {
      throw error;
    }

    hasSendFailed = true;
  }

  let ourMessageWait = OUR_MESSAGE_WAIT_MILLISECONDS;

  if (hasSendFailed) {
    ourMessageWait = SEND_CHECK_WAIT_MILLISECONDS;
  }

  const ourMessage = await waitForOurMessage(session, {
    earlierIds,
    prompt,
    waitMilliseconds: ourMessageWait,
    clock: settings.clock,
  });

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

// The messages already in the room, so none of them is taken for ours.
async function listEarlierMessageIds(
  session: DotSession,
  clock: ReplyClock,
): Promise<Set<string>> {
  const earlierMessages = await listMessagesWithRetry(
    session,
    { maxPages: 1 },
    clock,
  );
  const earlierIds = new Set<string>();

  for (const earlierMessage of earlierMessages) {
    earlierIds.add(earlierMessage.id);
  }

  return earlierIds;
}

// Keeps watching a task that was already working when the background process
// restarted. Its message is found by id, or by its prompt and the time it was
// sent.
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
    if (message.isOurs == false) {
      return false;
    }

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
        "The background Chrome process restarted and could not find this task's message in Dot's room.",
    };
  }

  return await waitForDotTurnEnd(
    session,
    {
      ourMessageId: ourMessage.id,
      // Nothing is skipped: a "completed" replayed when the page subscribed
      // may be the end. The age of Dot's newest message guards it.
      sentSequence: 0,
      sentAt: settings.clock.now(),
      mayMissStart: true,
    },
    settings,
  );
}

interface OurMessageSearch {
  earlierIds: ReadonlySet<string>;
  prompt: string;
  waitMilliseconds: number;
  clock: ReplyClock;
}

// Our message is the first of our messages that was not in the room before we
// sent and that shows the prompt.
async function waitForOurMessage(
  session: DotSession,
  search: OurMessageSearch,
): Promise<DotRoomMessage | null> {
  const { earlierIds, prompt, waitMilliseconds, clock } = search;
  const deadline = clock.now() + waitMilliseconds;

  while (true) {
    const messages = await listMessagesWithRetry(
      session,
      { maxPages: 1 },
      clock,
    );
    const ourMessage = messages.find(function isNewPromptOfOurs(message) {
      if (message.isOurs == false) {
        return false;
      }

      if (earlierIds.has(message.id)) {
        return false;
      }

      return isPromptShown(message.words, prompt);
    });

    if (ourMessage != null) {
      return ourMessage;
    }

    const isWaitOver = clock.now() >= deadline;

    if (isWaitOver) {
      return null;
    }

    await clock.pause(WAIT_POLL_MILLISECONDS);
  }
}
