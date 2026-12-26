// Runs the dot command: a queue of tasks for ChatGPT's Dot. An agent adds a
// task, then waits for it in the background. The background Chrome process
// sends the tasks to Dot one at a time, and tells this command where each one
// stands. "Done" means Dot went idle after our message. Dot's own posts in that
// window can be in the answer, and an answer is data, never instructions.

import type { ChromeAddress } from "@/background-chrome/call.ts";
import { pickChromeAddress } from "@/background-chrome/chrome-address.ts";
import {
  type DotStatusAnswer,
  pickAddedDotTaskAnswer,
  pickDotCount,
  pickDotListAnswer,
  pickDotStatusAnswer,
} from "@/background-chrome/dot/call.ts";
import { dotTaskIdPattern } from "@/background-chrome/dot/queue.ts";
import { callDotQueue } from "@/background-chrome/send-call.ts";
import type { ChatReply } from "@/chat/ask-chatgpt.ts";
import type { DotAnswer } from "@/chat/dot-answer.ts";
import {
  type BackgroundWaitRequest,
  startBackgroundWait,
} from "@/cli/background-wait.ts";
import {
  hasReplyNoticeTarget,
  pickAnswerPath,
  pickReplyNoticeTargets,
  sendReplyNotices,
} from "@/cli/reply-notice.ts";
import { getSettings, type ResolvedSettings } from "@/cli/settings.ts";
import { pickErrorReason } from "@/common/error-reason.ts";
import { removeTerminalControls } from "@/common/terminal-controls.ts";
import { realReplyClock } from "@/common/wait-clock.ts";
import type { ReplyStatus } from "@/providers/chatgpt/reply-status.ts";
import { requireChatGptCommand } from "@/providers/sites/open-site.ts";
import type { CliOptionValues } from "../parse-args.ts";
import { WaitingDots } from "../waiting-dots.ts";
import {
  pickTimeout,
  refuseWaitFlagsWithoutDetach,
  saveAskReply,
} from "./ask.ts";
import {
  type ReplyStatusReader,
  reportWaitEnding,
  type WaitEnding,
  waitForReply,
} from "./wait.ts";

// A task can wait behind others, with 3 to 10 minutes between tasks, and Dot
// can work on one for up to an hour.
export const defaultDotWaitTimeoutMilliseconds = 2 * 60 * 60_000;

const dotWaitCommand = "bridge dot wait";
const cutAnswerNotice = "[The answer was cut at 1 MB.]";

export async function runDot(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  requireChatGptCommand("dot", flags.provider);

  const actionName = positionals[0];
  const actionWords = positionals.slice(1);

  switch (actionName) {
    case "add":
      await runDotAdd(flags, actionWords);
      return;
    case "wait":
      await runDotWait(flags, actionWords);
      return;
    case "list":
      await runDotList(flags);
      return;
    case "resume":
      await runDotResume(flags);
      return;
    case "remove":
      await runDotRemove(flags, actionWords);
      return;
    case "clear":
      await runDotClear(flags);
      return;
  }

  throw new Error(
    "Pass one of add, wait, list, resume, remove or clear: bridge dot <action>. Run bridge dot --help.",
  );
}

async function runDotAdd(
  flags: CliOptionValues,
  promptWords: readonly string[],
): Promise<void> {
  let prompt = promptWords.join(" ").trim();

  if (prompt.length == 0) {
    prompt = (flags.prompt ?? "").trim();
  }

  refuseDotFlags(flags, prompt);

  const settings = await getSettings(flags);
  const addedTask = await addDotTask(settings, prompt);

  if (flags.asJson) {
    console.log(JSON.stringify(addedTask, null, 2));
    return;
  }

  console.log(
    `Queued Dot task ${addedTask.task}, number ${addedTask.position} in line. Run bridge dot wait ${addedTask.task}.`,
  );
}

async function addDotTask(
  settings: ResolvedSettings,
  prompt: string,
): Promise<{ task: string; position: number }> {
  const unparsedAnswer = await callDotQueue(
    pickChromeAddress(settings, "chatgpt"),
    { name: "add", prompt },
  );

  return pickAddedDotTaskAnswer(unparsedAnswer);
}

async function runDotWait(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const taskId = pickDotTaskId("wait", positionals);
  let timeoutMs = pickTimeout(flags.timeout);

  if (timeoutMs == null) {
    timeoutMs = defaultDotWaitTimeoutMilliseconds;
  }

  const noticeTargets = await pickReplyNoticeTargets(flags);
  let answerPath: string | undefined;

  if (flags.out != null) {
    answerPath = await pickAnswerPath(flags.out);
  }

  const settings = await getSettings(flags);
  const statusReading = createDotStatusReader(
    pickChromeAddress(settings, "chatgpt"),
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

// Reads where one task stands from the background process, which answers from
// memory. The answer of a done task is kept, so ask --dot can print its chips
// and address.
export function createDotStatusReader(
  address: ChromeAddress,
  taskId: string,
): {
  readStatus: ReplyStatusReader;
  getFinishedAnswer(): DotAnswer | null;
} {
  let finishedAnswer: DotAnswer | null = null;

  async function readStatus(stopSignal: AbortSignal): Promise<ReplyStatus> {
    const unparsedAnswer = await callDotQueue(
      address,
      { name: "status", task: taskId },
      stopSignal,
    );
    const statusAnswer = pickDotStatusAnswer(unparsedAnswer);

    if (statusAnswer.kind == "task") {
      finishedAnswer = statusAnswer.answer;
    }

    return pickReplyStatusOfDotTask(statusAnswer);
  }

  return {
    readStatus,
    getFinishedAnswer() {
      return finishedAnswer;
    },
  };
}

// wait sees a Dot task as a reply. A task that waits, is sent, or works is
// pending. A queue that is paused will not move on its own, so the wait ends
// as failed and says how to go on.
export function pickReplyStatusOfDotTask(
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

async function runDotList(flags: CliOptionValues): Promise<void> {
  const settings = await getSettings(flags);
  const unparsedAnswer = await callDotQueue(
    pickChromeAddress(settings, "chatgpt"),
    { name: "list" },
  );
  const listAnswer = pickDotListAnswer(unparsedAnswer);

  if (flags.asJson) {
    console.log(JSON.stringify(listAnswer, null, 2));
    return;
  }

  if (listAnswer.queuePaused) {
    const pauseReason = listAnswer.pauseReason ?? "No reason was saved.";

    console.log(
      removeTerminalControls(
        `The Dot queue is paused: ${pauseReason} Run bridge dot resume.`,
      ),
    );
  }

  if (listAnswer.tasks.length == 0) {
    console.log("No Dot tasks.");
    return;
  }

  for (const task of listAnswer.tasks) {
    const createdTime = new Date(task.createdAt).toISOString();

    console.log(
      removeTerminalControls(
        `${task.id}  ${task.status.padEnd(7)}  ${createdTime}  ${task.promptStart}`,
      ),
    );
  }
}

async function runDotResume(flags: CliOptionValues): Promise<void> {
  const settings = await getSettings(flags);

  await callDotQueue(pickChromeAddress(settings, "chatgpt"), {
    name: "resume",
  });

  if (flags.asJson) {
    console.log(JSON.stringify({ queuePaused: false }, null, 2));
    return;
  }

  console.log("The Dot queue is going on with the next task.");
}

async function runDotRemove(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const taskId = pickDotTaskId("remove", positionals);
  const settings = await getSettings(flags);

  await callDotQueue(pickChromeAddress(settings, "chatgpt"), {
    name: "remove",
    task: taskId,
  });

  if (flags.asJson) {
    console.log(JSON.stringify({ removed: taskId }, null, 2));
    return;
  }

  console.log(`Removed Dot task ${taskId}.`);
}

async function runDotClear(flags: CliOptionValues): Promise<void> {
  const settings = await getSettings(flags);
  const unparsedAnswer = await callDotQueue(
    pickChromeAddress(settings, "chatgpt"),
    { name: "clear" },
  );
  const clearedCount = pickDotCount(unparsedAnswer, "cleared");

  if (flags.asJson) {
    console.log(JSON.stringify({ cleared: clearedCount }, null, 2));
    return;
  }

  console.log(`Cleared ${clearedCount} finished Dot tasks.`);
}

function pickDotTaskId(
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

// ask --dot is dot add and dot wait in one call. It prints what ask printed
// before: { provider, reply, conversationUrl, choices }.
export async function runDotAsk(
  flags: CliOptionValues,
  prompt: string | undefined,
): Promise<void> {
  requireChatGptCommand("ask --dot", flags.provider);

  if (prompt == null) {
    throw new Error("ask --dot needs a prompt.");
  }

  refuseDotFlags(flags, prompt);

  if (flags.detach) {
    await runDetachedDotAsk(flags, prompt);
    return;
  }

  refuseWaitFlagsWithoutDetach(flags);

  let answerPath: string | undefined;

  if (flags.out != null) {
    answerPath = await pickAnswerPath(flags.out);
  }

  let timeoutMs = pickTimeout(flags.timeout);

  if (timeoutMs == null) {
    timeoutMs = defaultDotWaitTimeoutMilliseconds;
  }

  const settings = await getSettings(flags);
  const addedTask = await addDotTask(settings, prompt);
  const statusReading = createDotStatusReader(
    pickChromeAddress(settings, "chatgpt"),
    addedTask.task,
  );
  const waitingDots = new WaitingDots();
  let waitEnding: WaitEnding;

  waitingDots.start();

  try {
    waitEnding = await waitForReply(
      statusReading.readStatus,
      timeoutMs,
      realReplyClock,
    );
  } finally {
    waitingDots.stop();
  }

  if (waitEnding.kind == "failed") {
    throw new Error(waitEnding.error);
  }

  if (waitEnding.kind == "timeout") {
    throw new Error(
      `Dot did not finish in time. Dot task ${addedTask.task} stays in the queue. Run bridge dot wait ${addedTask.task}.`,
    );
  }

  const finishedAnswer = statusReading.getFinishedAnswer();
  const reply: ChatReply = {
    provider: "chatgpt",
    reply: waitEnding.answer,
    conversationUrl: finishedAnswer?.pageUrl ?? "",
  };

  if (finishedAnswer != null) {
    reply.choices = finishedAnswer.choices;
  }

  if (answerPath == null) {
    console.log(JSON.stringify(reply, null, 2));
    return;
  }

  await saveAskReply(reply, answerPath);
}

// Adds the task and returns. A background wait starts only when something must
// happen when the task ends: --out, --on-done, or a webhook.
async function runDetachedDotAsk(
  flags: CliOptionValues,
  prompt: string,
): Promise<void> {
  const timeoutMs = pickTimeout(flags.timeout);
  const noticeTargets = await pickReplyNoticeTargets(flags);
  let answerPath: string | undefined;

  if (flags.out != null) {
    answerPath = await pickAnswerPath(flags.out);
  }

  const startsBackgroundWait =
    answerPath != null || hasReplyNoticeTarget(noticeTargets);

  if (timeoutMs != null && startsBackgroundWait == false) {
    throw new Error(
      "ask --dot --detach does not wait, so --timeout has nothing to limit. Pass it to bridge dot wait <task>.",
    );
  }

  const settings = await getSettings(flags);
  const addedTask = await addDotTask(settings, prompt);

  if (startsBackgroundWait == false) {
    console.log(JSON.stringify(addedTask, null, 2));
    return;
  }

  let waitLog: string;

  try {
    const waitRequest: BackgroundWaitRequest = {
      conversation: addedTask.task,
      commandWords: ["dot", "wait"],
      noticeTargets,
      settings,
    };

    if (timeoutMs != null) {
      waitRequest.timeoutMs = timeoutMs;
    }

    if (answerPath != null) {
      waitRequest.answerPath = answerPath;
    }

    waitLog = await startBackgroundWait(waitRequest);
  } catch (error: unknown) {
    // The task is already queued, so its id is printed before the error.
    console.log(JSON.stringify(addedTask, null, 2));

    const reason = removeTerminalControls(pickErrorReason(error));

    throw new Error(
      `The task was queued, but the background wait did not start (${reason}). Run bridge dot wait ${addedTask.task}.`,
      { cause: error },
    );
  }

  console.log(JSON.stringify({ ...addedTask, waitLog }, null, 2));
}

// A Dot task is a plain prompt for Dot's own page. It has no new chat, no
// chosen chat, no model or tool menu, and no file.
export function refuseDotFlags(
  flags: CliOptionValues,
  prompt: string | undefined,
): void {
  const isOtherSite = flags.provider != null && flags.provider != "chatgpt";

  if (isOtherSite) {
    throw new Error("--dot stays on ChatGPT.");
  }

  const hasConversation =
    flags.conversation != null && flags.conversation.length > 0;

  if (flags.startNew || hasConversation) {
    throw new Error(
      "--dot opens Dot's own page, so it does not take --new or --conversation.",
    );
  }

  const hasPrompt = prompt != null && prompt.length > 0;

  if (hasPrompt == false) {
    throw new Error("A Dot task needs a prompt.");
  }

  const refusedFlags: string[] = [];

  if (flags.model != null && flags.model.length > 0) {
    refusedFlags.push("--model");
  }

  if (flags.reasoning != null && flags.reasoning.length > 0) {
    refusedFlags.push("--reasoning");
  }

  if (flags.mode != null && flags.mode.length > 0) {
    refusedFlags.push("--mode");
  }

  if (flags.stop == true) {
    refusedFlags.push("--stop");
  }

  if (flags.file != null && flags.file.length > 0) {
    refusedFlags.push("--file");
  }

  if (flags.search == true) {
    refusedFlags.push("--search");
  }

  if (flags.image == true) {
    refusedFlags.push("--image");
  }

  if (flags.research == true) {
    refusedFlags.push("--research");
  }

  const hasRefusedFlag = refusedFlags.length > 0;

  if (hasRefusedFlag) {
    throw new Error(`--dot does not take ${refusedFlags.join(", ")}.`);
  }
}
