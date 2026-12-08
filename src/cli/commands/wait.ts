// Runs the wait command: asks the Chrome hold again and again where a ChatGPT
// reply stands, and ends when the reply is done, has failed, or time runs out.

import { setTimeout as pauseFor } from "node:timers/promises";
import {
  getReplyStatusThroughChromeHold,
  type HoldCall,
} from "@/chrome-hold/chrome-hold.ts";
import { pickHoldAddress } from "@/chrome-hold/fresh-hold.ts";
import {
  type FinishedReply,
  pickAnswerPath,
  pickReplyNoticeTargets,
  sendReplyNotices,
} from "@/cli/reply-notice.ts";
import { getSettings } from "@/cli/settings.ts";
import { pickErrorReason } from "@/common/error-reason.ts";
import { writePrivateFile } from "@/common/private-file.ts";
import {
  removeControlCharacters,
  removeTerminalControls,
} from "@/common/terminal-controls.ts";
import { unsavedConversationPrefix } from "@/providers/chatgpt/chatgpt-conversations.ts";
import type { ReplyStatus } from "@/providers/chatgpt/reply-status.ts";
import { requireChatGptCommand } from "@/providers/sites/open-site.ts";
import type { CliOptionValues } from "../parse-args.ts";
import { pickTimeout } from "./ask.ts";
import { pickExactConversationId } from "./retry.ts";

export const defaultWaitTimeoutMilliseconds = 1_800_000;
// A reply on its way is checked this often.
const pendingPauseMilliseconds = 10_000;
// When ChatGPT or the page cannot answer, the pause doubles up to a minute.
const firstBusyPauseMilliseconds = 5_000;
const longestBusyPauseMilliseconds = 60_000;
// ChatGPT may take a moment to save a chat that was just sent.
const missingGraceMilliseconds = 60_000;
// A read that throws, as when the Chrome hold restarts, is tried again like a
// busy one. This many failed reads in a row end the wait with the last error.
const longestReadFailureStreak = 5;

const failedReplyExitCode = 2;
// The exit code the timeout command uses, so scripts can tell a timeout apart.
const timeoutExitCode = 124;

export interface ReplyClock {
  now(): number;
  pause(milliseconds: number, stopSignal?: AbortSignal): Promise<void>;
}

export const realReplyClock: ReplyClock = {
  now() {
    return Date.now();
  },
  async pause(milliseconds, stopSignal) {
    if (stopSignal == null) {
      await pauseFor(milliseconds);
      return;
    }

    await pauseFor(milliseconds, undefined, { signal: stopSignal });
  },
};

// canSeeFailure on a timeout says whether a tab of the chat was open the last
// time the reply was seen on its way. Without one a failed reply looks slow.
export type WaitEnding =
  | { kind: "done"; answer: string }
  | { kind: "failed"; error: string }
  | { kind: "timeout"; canSeeFailure: boolean };

export type ReplyStatusReader = (
  stopSignal: AbortSignal,
) => Promise<ReplyStatus>;

export async function waitForReply(
  getReplyStatus: ReplyStatusReader,
  timeoutMs: number,
  clock: ReplyClock,
): Promise<WaitEnding> {
  const deadline = clock.now() + timeoutMs;
  // A failure can be seen only once a read finds an open tab of the chat.
  let canSeeFailure = false;
  let busyPauseMilliseconds = firstBusyPauseMilliseconds;
  let firstMissingAt: number | undefined;
  let readFailureStreak = 0;

  while (true) {
    const timeLeft = deadline - clock.now();
    const isOutOfTime = timeLeft <= 0;

    if (isOutOfTime) return { kind: "timeout", canSeeFailure };

    let replyStatus: ReplyStatus | null;

    try {
      replyStatus = await getReplyStatusBeforeDeadline(
        getReplyStatus,
        timeLeft,
        clock,
      );
      readFailureStreak = 0;
    } catch (error: unknown) {
      readFailureStreak += 1;

      const hasFailedTooOften = readFailureStreak >= longestReadFailureStreak;

      if (hasFailedTooOften) throw error;

      const reason = pickErrorReason(error);

      console.error(
        removeTerminalControls(
          `Could not read the reply status, trying again: ${reason}`,
        ),
      );
      replyStatus = { kind: "busy", reason };
    }

    if (replyStatus == null) return { kind: "timeout", canSeeFailure };

    let nextPauseMilliseconds = pendingPauseMilliseconds;

    switch (replyStatus.kind) {
      case "done":
        return { kind: "done", answer: replyStatus.answer };
      case "failed":
        return { kind: "failed", error: replyStatus.error };
      case "signed-out":
        throw new Error(
          "ChatGPT is signed out in Chrome. Sign in, then run bridge wait <id> again.",
        );
      case "refused":
        throw new Error(
          `ChatGPT refused to show the conversation (HTTP ${replyStatus.httpStatus}).`,
        );
      case "session-refused":
        throw new Error(
          `ChatGPT's sign-in check answered HTTP ${replyStatus.httpStatus}. Open ChatGPT in Chrome, check it works, then run bridge wait <id> again.`,
        );
      case "missing": {
        if (firstMissingAt == null) firstMissingAt = clock.now();

        const isMissingTooLong =
          clock.now() - firstMissingAt >= missingGraceMilliseconds;

        if (isMissingTooLong) {
          throw new Error(
            "ChatGPT has no saved conversation with this id, or it has no prompt yet. Check the id.",
          );
        }

        break;
      }
      case "pending":
        canSeeFailure = replyStatus.canSeeFailure;
        busyPauseMilliseconds = firstBusyPauseMilliseconds;
        firstMissingAt = undefined;
        break;
      case "busy":
        nextPauseMilliseconds = busyPauseMilliseconds;
        busyPauseMilliseconds = Math.min(
          busyPauseMilliseconds * 2,
          longestBusyPauseMilliseconds,
        );
        break;
    }

    const pauseMilliseconds = Math.max(
      0,
      Math.min(nextPauseMilliseconds, deadline - clock.now()),
    );

    await clock.pause(pauseMilliseconds);
  }
}

// One read may hang while the hold is busy with another call, so it races the
// time left. Null means time ran out first; the losing side is stopped.
async function getReplyStatusBeforeDeadline(
  getReplyStatus: ReplyStatusReader,
  timeLeft: number,
  clock: ReplyClock,
): Promise<ReplyStatus | null> {
  const readStopper = new AbortController();
  const deadlineStopper = new AbortController();

  try {
    return await Promise.race([
      getReplyStatus(readStopper.signal),
      clock
        .pause(timeLeft, deadlineStopper.signal)
        .then(function markTimeout() {
          return null;
        }),
    ]);
  } finally {
    readStopper.abort();
    deadlineStopper.abort();
  }
}

export async function runWait(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  requireChatGptCommand("wait", flags.provider);

  const conversationId = pickExactConversationId("wait", positionals);
  const isUnsavedChat = conversationId.startsWith(unsavedConversationPrefix);

  if (isUnsavedChat) {
    throw new Error(
      "This chat was never saved by ChatGPT, so there is no reply to wait for.",
    );
  }

  let timeoutMs = pickTimeout(flags.timeout);

  if (timeoutMs == null) timeoutMs = defaultWaitTimeoutMilliseconds;

  const noticeTargets = await pickReplyNoticeTargets(flags);
  let answerPath: string | undefined;

  if (flags.out != null) answerPath = await pickAnswerPath(flags.out);

  const settings = await getSettings(flags);
  const statusCall: HoldCall = {
    kind: "reply-status",
    address: pickHoldAddress(settings, "chatgpt"),
    query: conversationId,
  };

  function getConversationReplyStatus(stopSignal: AbortSignal) {
    return getReplyStatusThroughChromeHold(statusCall, stopSignal);
  }

  let waitEnding: WaitEnding;

  try {
    waitEnding = await waitForReply(
      getConversationReplyStatus,
      timeoutMs,
      realReplyClock,
    );
  } catch (error: unknown) {
    // The hooks still hear that the wait ended, then the error is shown.
    await sendReplyNotices(noticeTargets, {
      conversation: conversationId,
      status: "error",
    });
    throw error;
  }

  const finishedReply = await reportWaitEnding(
    conversationId,
    waitEnding,
    answerPath,
    flags.asJson,
  );

  await sendReplyNotices(noticeTargets, finishedReply);
}

// Prints how the wait ended and sets the exit code. A done answer is always
// printed, even when --out could not save it, so a long reply is never lost.
export async function reportWaitEnding(
  conversationId: string,
  waitEnding: WaitEnding,
  answerPath: string | undefined,
  asJson: boolean,
): Promise<FinishedReply> {
  const finishedReply: FinishedReply = {
    conversation: conversationId,
    status: waitEnding.kind,
  };

  switch (waitEnding.kind) {
    case "done": {
      finishedReply.answer = waitEnding.answer;

      const hasNoAnswerText = waitEnding.answer.trim().length == 0;

      if (hasNoAnswerText) console.error("The reply had no text.");

      if (answerPath != null) {
        try {
          await writePrivateFile(
            answerPath,
            removeControlCharacters(waitEnding.answer),
          );
          finishedReply.answerPath = answerPath;
        } catch (error: unknown) {
          console.error(
            removeTerminalControls(
              `Could not save the answer to ${answerPath}: ${pickErrorReason(error)}`,
            ),
          );
        }
      }

      if (asJson) {
        console.log(JSON.stringify(finishedReply, null, 2));
        return finishedReply;
      }

      console.log(removeTerminalControls(waitEnding.answer));

      const savedAnswerPath = finishedReply.answerPath;

      if (savedAnswerPath != null) {
        console.error(
          removeTerminalControls(`Saved the answer to ${savedAnswerPath}.`),
        );
      }

      return finishedReply;
    }
    case "failed": {
      process.exitCode = failedReplyExitCode;

      if (asJson) {
        console.log(
          JSON.stringify(
            { ...finishedReply, error: waitEnding.error },
            null,
            2,
          ),
        );
        return finishedReply;
      }

      console.error(removeTerminalControls(waitEnding.error));
      return finishedReply;
    }
    case "timeout": {
      process.exitCode = timeoutExitCode;

      let timeoutNotice = `Timed out waiting for ${conversationId}. Run bridge wait ${conversationId} again.`;

      if (waitEnding.canSeeFailure == false) {
        timeoutNotice +=
          " Open the chat in Chrome so a failed reply can be seen.";
      }

      if (asJson) {
        console.log(
          JSON.stringify(
            {
              ...finishedReply,
              canSeeFailure: waitEnding.canSeeFailure,
              error: timeoutNotice,
            },
            null,
            2,
          ),
        );
        return finishedReply;
      }

      console.error(timeoutNotice);
      return finishedReply;
    }
  }
}
