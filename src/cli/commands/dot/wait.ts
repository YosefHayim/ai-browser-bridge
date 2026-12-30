// Waits for one Dot task. The background Chrome process tells where the task
// stands, and a task is read like a reply: pending, done, or failed. dot wait
// runs here, and ask --dot uses the same status reader.

import type { ChromeAddress } from "@/background-chrome/call.ts";
import { readChromeAddress } from "@/background-chrome/chrome-address.ts";
import {
  type DotStatusAnswer,
  parseDotStatusAnswer,
} from "@/background-chrome/dot/call.ts";
import { dotTaskIdPattern } from "@/background-chrome/dot/task.ts";
import { callDotQueue } from "@/background-chrome/send-call.ts";
import type { DotAnswer } from "@/chat/dot/answer.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import {
  readReplyNoticeTargets,
  requireAnswerPath,
  sendReplyNotices,
} from "@/cli/reply-notice.ts";
import { getSettings } from "@/cli/settings.ts";
import { realReplyClock } from "@/common/wait-clock.ts";
import type { ReplyStatus } from "@/providers/chatgpt/reply-status.ts";
import { readTimeout } from "../ask/timeout.ts";
import {
  type ReplyStatusReader,
  reportWaitEnding,
  type WaitEnding,
  waitForReply,
} from "../wait.ts";

// A task can wait behind others, with 3 to 10 minutes between tasks, and Dot
// can work on one for up to an hour.
export const defaultDotWaitTimeoutMilliseconds = 2 * 60 * 60_000;

const dotWaitCommand = "bridge dot wait";
const cutAnswerNotice = "[The answer was cut at 1 MB.]";

export async function runDotWait(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const taskId = requireDotTaskId("wait", positionals);
  let timeoutMs = readTimeout(flags.timeout);

  if (timeoutMs == null) {
    timeoutMs = defaultDotWaitTimeoutMilliseconds;
  }

  const noticeTargets = await readReplyNoticeTargets(flags);
  let answerPath: string | undefined;

  if (flags.out != null) {
    answerPath = await requireAnswerPath(flags.out);
  }

  const settings = await getSettings(flags);
  const statusReading = createDotStatusReader(
    readChromeAddress(settings, "chatgpt"),
    taskId,
  );
  let waitEnding: WaitEnding;

  try {
    waitEnding = await waitForReply(
      statusReading.readStatus,
      timeoutMs,
      realReplyClock,
    );
  } catch (error: unknown) {
    // The hooks still hear that the wait ended, then the error is shown.
    await sendReplyNotices(noticeTargets, {
      conversation: taskId,
      status: "error",
    });
    throw error;
  }

  // The notices run here, in this command, and never in the background Chrome
  // process.
  const finishedReply = await reportWaitEnding(
    taskId,
    waitEnding,
    answerPath,
    flags.asJson,
    dotWaitCommand,
  );

  await sendReplyNotices(noticeTargets, finishedReply);
}

export function requireDotTaskId(
  actionName: "wait" | "remove",
  positionals: readonly string[],
): string {
  const taskId = positionals[0]?.trim() ?? "";
  const isOneTaskId = positionals.length == 1 && dotTaskIdPattern.test(taskId);

  if (isOneTaskId == false) {
    throw new Error(
      `Pass one Dot task id of 12 letters and digits: bridge dot ${actionName} <task>.`,
    );
  }

  return taskId;
}

export interface DotStatusReading {
  readStatus: ReplyStatusReader;
  getFinishedAnswer(): DotAnswer | null;
  getLastSeenStatus(): DotStatusAnswer | null;
}

// Reads where one task stands from the background process, which answers from
// memory. The answer of a done task is kept, so ask --dot can print its chips
// and address.
export function createDotStatusReader(
  address: ChromeAddress,
  taskId: string,
): DotStatusReading {
  let lastSeenStatus: DotStatusAnswer | null = null;

  async function readStatus(stopSignal: AbortSignal): Promise<ReplyStatus> {
    const unparsedAnswer = await callDotQueue(
      address,
      { name: "status", task: taskId },
      stopSignal,
    );
    const statusAnswer = parseDotStatusAnswer(unparsedAnswer);

    // A busy queue says nothing about the task, so what was seen before stays.
    if (statusAnswer.kind != "busy") {
      lastSeenStatus = statusAnswer;
    }

    return getReplyStatusOfDotTask(statusAnswer);
  }

  return {
    readStatus,
    getFinishedAnswer() {
      if (lastSeenStatus?.kind == "task") {
        return lastSeenStatus.answer;
      }

      return null;
    },
    getLastSeenStatus() {
      return lastSeenStatus;
    },
  };
}

// wait sees a Dot task as a reply. A task that waits, is sent, or works is
// pending. A queue that is paused will not move on its own, so the wait ends
// as failed and says how to go on.
export function getReplyStatusOfDotTask(
  statusAnswer: DotStatusAnswer,
): ReplyStatus {
  if (statusAnswer.kind == "busy") {
    return { kind: "busy", reason: statusAnswer.reason };
  }

  if (statusAnswer.kind == "missing") {
    return {
      kind: "failed",
      error:
        "No Dot task has this id. It may have been removed with bridge dot remove or bridge dot clear.",
    };
  }

  if (statusAnswer.status == "done") {
    return { kind: "done", answer: createDoneWords(statusAnswer.answer) };
  }

  if (statusAnswer.status == "failed") {
    return {
      kind: "failed",
      error: statusAnswer.error ?? "The Dot task failed.",
    };
  }

  if (statusAnswer.queuePaused) {
    const pauseReason = statusAnswer.pauseReason ?? "No reason was saved.";

    return {
      kind: "failed",
      error: `The Dot queue is paused: ${pauseReason}`,
    };
  }

  return { kind: "pending", canSeeFailure: true };
}

function createDoneWords(answer: DotAnswer | null): string {
  if (answer == null) {
    return "";
  }

  if (answer.wasCut) {
    return `${answer.words}\n\n${cutAnswerNotice}`;
  }

  return answer.words;
}
