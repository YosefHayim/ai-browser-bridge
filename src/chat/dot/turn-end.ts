// Waits until Dot's turn after our message is over, then reads the answer.

import { getErrorReason } from "@/common/error-reason.ts";
import { removeTerminalControls } from "@/common/terminal-controls.ts";
import type { ReplyClock } from "@/common/wait-clock.ts";
import type { DotLiveTurn } from "@/providers/chatgpt/dot-live-state.ts";
import type { DotRoomMessage } from "@/providers/chatgpt/dot-room.ts";
import { createAnswer, type DotAnswer } from "./answer.ts";
import { isTurnRunning, QUIET_HEARTBEAT_MILLISECONDS } from "./idle.ts";
import type { DotLiveWatcher } from "./live-watcher.ts";
import {
  type DotSession,
  largestReloadCount,
  listMessagesWithRetry,
  reloadDotPage,
  SILENT_SOCKET_MILLISECONDS,
  WAIT_POLL_MILLISECONDS,
} from "./session.ts";

// Frames flow but none of them is a status, an error or a heartbeat: the site
// changed its format.
const NO_LIVE_STATUS_MILLISECONDS = 10 * 60_000;
// A completed status that comes while heartbeats still come may be an older
// turn's status sent again on a resubscribe, so it counts only once they pause.
const RECENT_HEARTBEAT_MILLISECONDS = 10_000;
// After a reload the "in_progress" frame may have been missed. A "completed"
// is then accepted only when Dot's newest message is this old.
const MISSED_START_GRACE_MILLISECONDS = 60_000;
const MESSAGE_CHECK_MILLISECONDS = 10_000;
const largestStableReadCount = 6;
const largestAnswerPageCount = 20;

export interface DotWatchedMessage {
  ourMessageId: string;
  // The count of live statuses heard when the prompt was sent.
  sentSequence: number;
  sentAt: number;
  // True after a restart or reload, when the "in_progress" frame can be missed.
  mayMissStart: boolean;
}

export interface DotRunSettings {
  clock: ReplyClock;
  timeoutMs: number;
}

export type DotTaskEnding =
  | { kind: "done"; answer: DotAnswer }
  | { kind: "failed"; error: string };

export async function waitForDotTurnEnd(
  session: DotSession,
  watched: DotWatchedMessage,
  settings: DotRunSettings,
): Promise<DotTaskEnding> {
  const clock = settings.clock;
  const deadline = clock.now() + settings.timeoutMs;
  const watcher = session.watcher;
  const reloads = { count: 0, mayMissStart: watched.mayMissStart };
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

    const isSocketUsable = await reloadIfSocketSilent(session, reloads, clock);

    if (isSocketUsable == false) {
      return {
        kind: "failed",
        error:
          "Dot's live updates stopped and a reload did not bring them back.",
      };
    }

    const hasHeardNoSignal =
      watcher.sequence == watched.sentSequence &&
      watcher.frameCount > framesAtStart;
    const noStatusFor = clock.now() - watched.sentAt;
    const isStatusMissingTooLong =
      hasHeardNoSignal && noStatusFor >= NO_LIVE_STATUS_MILLISECONDS;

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
      reloads.mayMissStart,
      clock.now(),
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

      if (answer != null) {
        return { kind: "done", answer };
      }
    }

    await clock.pause(WAIT_POLL_MILLISECONDS);
  }
}

// Reloads a page whose socket went silent. False means it was silent again
// after the last allowed reload.
async function reloadIfSocketSilent(
  session: DotSession,
  reloads: { count: number; mayMissStart: boolean },
  clock: ReplyClock,
): Promise<boolean> {
  const silentFor = clock.now() - session.watcher.lastFrameAt;

  if (silentFor < SILENT_SOCKET_MILLISECONDS) {
    return true;
  }

  if (reloads.count >= largestReloadCount) {
    return false;
  }

  reloads.count += 1;
  reloads.mayMissStart = true;
  await reloadDotPage(session);

  return true;
}

// "ended": after the send we saw Dot work (a heartbeat or a turn in progress),
// and then either the status turned "completed", or no heartbeat came for a
// minute while the latest status is not a turn in progress.
// "maybe-ended": no work was seen (the start can be missed after a reload or
// restart), but the newest status is "completed". It counts only when the
// messages show Dot has been quiet for a while.
// "working": no end yet.
export type DotTurnEnding = "ended" | "maybe-ended" | "working";

type HeardTurn = Pick<
  DotLiveWatcher,
  "changes" | "sequence" | "latestTurn" | "lastHeartbeatAt" | "listeningSince"
>;

export function findTurnEnding(
  watcher: HeardTurn,
  sentSequence: number,
  mayMissStart: boolean,
  now: number,
): DotTurnEnding {
  const changesAfterSend = watcher.changes.filter(function isAfterSend(change) {
    return change.sequence > sentSequence;
  });
  const workIndex = changesAfterSend.findIndex(function isWorkSignal(change) {
    return change.signal == "in_progress" || change.signal == "heartbeat";
  });
  const hasSeenWork = workIndex != -1;

  if (hasSeenWork) {
    const changesSinceWork = changesAfterSend.slice(workIndex);

    return findEndingOfSeenWork(watcher, changesSinceWork, now);
  }

  const latestTurn = watcher.latestTurn;
  const isLatestOver = latestTurn != null && isTurnOver(latestTurn);
  const hasHeardSignalAfterSend = watcher.sequence > sentSequence;
  const canAcceptMissedStart =
    mayMissStart && isLatestOver && hasHeardSignalAfterSend;

  if (canAcceptMissedStart) {
    return "maybe-ended";
  }

  return "working";
}

// The first change is the one that showed Dot at work.
function findEndingOfSeenWork(
  watcher: HeardTurn,
  changesSinceWork: HeardTurn["changes"],
  now: number,
): DotTurnEnding {
  const laterChanges = changesSinceWork.slice(1);
  const hasCompleted = laterChanges.some(function isCompleted(change) {
    return change.signal == "completed";
  });

  const lastHeartbeatAt = watcher.lastHeartbeatAt;
  const isHeartbeatRecent =
    lastHeartbeatAt != null &&
    now - lastHeartbeatAt < RECENT_HEARTBEAT_MILLISECONDS;

  if (hasCompleted && isHeartbeatRecent == false) {
    return "ended";
  }

  const latestTurn = watcher.latestTurn;
  const isTurnInProgress = latestTurn != null && isTurnRunning(latestTurn);
  const firstWorkAt = changesSinceWork[0]?.at ?? now;
  const quietSince = Math.max(firstWorkAt, watcher.lastHeartbeatAt ?? 0);
  const isHeartbeatQuiet = now - quietSince >= QUIET_HEARTBEAT_MILLISECONDS;

  if (isTurnInProgress == false && isHeartbeatQuiet) {
    return "ended";
  }

  return "working";
}

function isTurnOver(liveTurn: DotLiveTurn): boolean {
  const isCompleted = liveTurn.turnStatus == "completed";
  const isStillActive = liveTurn.isActive == true;

  return isCompleted && isStillActive == false;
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

  if (newestDotMessage == null) {
    return null;
  }

  if (turnEnding == "maybe-ended") {
    const newestAge = settings.clock.now() - newestDotMessage.createdAt;
    const isNewestRecent = newestAge < MISSED_START_GRACE_MILLISECONDS;

    if (isNewestRecent) {
      return null;
    }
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

    if (isSameAsBefore) {
      return dotMessages;
    }

    previousKey = readKey;

    await clock.pause(WAIT_POLL_MILLISECONDS);
  }

  return dotMessages;
}

function isFromDot(message: DotRoomMessage): boolean {
  return message.isOurs == false;
}

// The words a task's error keeps. They never hold the prompt or an answer.
export function describeTaskError(error: unknown): string {
  return removeTerminalControls(getErrorReason(error)).slice(0, 300);
}
