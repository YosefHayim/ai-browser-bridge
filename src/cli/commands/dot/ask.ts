// ask --dot: adds a Dot task and waits for its answer, or with --detach adds it
// and returns. Also holds the task adding and the flag refusals that dot add
// shares with it.

import { readChromeAddress } from "@/background-chrome/chrome-address.ts";
import {
  type DotStatusAnswer,
  parseAddedDotTaskAnswer,
} from "@/background-chrome/dot/call.ts";
import { callDotQueue } from "@/background-chrome/send-call.ts";
import type { ChatReply } from "@/chat/ask-chatgpt.ts";
import {
  type BackgroundWaitRequest,
  startBackgroundWait,
} from "@/cli/background-wait.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import {
  hasReplyNoticeTarget,
  readReplyNoticeTargets,
  requireAnswerPath,
} from "@/cli/reply-notice.ts";
import { getSettings, type ResolvedSettings } from "@/cli/settings.ts";
import { WaitingDots } from "@/cli/waiting-dots.ts";
import { getErrorReason } from "@/common/error-reason.ts";
import { removeTerminalControls } from "@/common/terminal-controls.ts";
import { realReplyClock } from "@/common/wait-clock.ts";
import { requireChatGptCommand } from "@/providers/sites/site-by-name.ts";
import { refuseWaitFlagsWithoutDetach, saveAskReply } from "../ask/detached.ts";
import { readTimeout } from "../ask/timeout.ts";
import { type WaitEnding, waitForReply } from "../wait.ts";
import {
  createDotStatusReader,
  type DotStatusReading,
  defaultDotWaitTimeoutMilliseconds,
} from "./wait.ts";

export async function addDotTask(
  settings: ResolvedSettings,
  prompt: string,
): Promise<{ task: string; position: number }> {
  const unparsedAnswer = await callDotQueue(
    readChromeAddress(settings, "chatgpt"),
    { name: "add", prompt },
  );

  return parseAddedDotTaskAnswer(unparsedAnswer);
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
    answerPath = await requireAnswerPath(flags.out);
  }

  let timeoutMs = readTimeout(flags.timeout);

  if (timeoutMs == null) {
    timeoutMs = defaultDotWaitTimeoutMilliseconds;
  }

  const settings = await getSettings(flags);
  const addedTask = await addDotTask(settings, prompt);
  const statusReading = createDotStatusReader(
    readChromeAddress(settings, "chatgpt"),
    addedTask.task,
  );

  // The prompt is in the queue from here on, so every error must say so.
  try {
    const reply = await waitForDotReply(statusReading, timeoutMs);

    if (answerPath == null) {
      console.log(JSON.stringify(reply, null, 2));
      return;
    }

    await saveAskReply(reply, answerPath);
  } catch (error: unknown) {
    const reason = getErrorReason(error);
    const queuedPromptAdvice = describeQueuedPrompt(
      addedTask.task,
      statusReading.getLastSeenStatus(),
    );

    throw new Error(`${reason}\n${queuedPromptAdvice}`, { cause: error });
  }
}

// Tells where a queued prompt is and what to run next, so it is not sent twice.
function describeQueuedPrompt(
  taskId: string,
  lastSeenStatus: DotStatusAnswer | null,
): string {
  // dot clear also removes tasks that were sent, so dot list cannot tell.
  if (lastSeenStatus?.kind == "missing") {
    return `Your prompt was Dot task ${taskId}, which may already have been sent. Do not send it again before you look in Dot itself.`;
  }

  let whereItIs = `Your prompt is Dot task ${taskId}, which may have been sent.`;
  let nextCommand = `bridge dot wait ${taskId}`;

  if (lastSeenStatus?.kind == "task") {
    if (lastSeenStatus.status == "queued") {
      whereItIs = `Your prompt waits as Dot task ${taskId}.`;
    }

    if (lastSeenStatus.status == "done") {
      whereItIs = `Your prompt was Dot task ${taskId}, which is done.`;
    }

    if (lastSeenStatus.status == "failed") {
      whereItIs = `Your prompt was Dot task ${taskId}, which failed.`;
    }

    if (lastSeenStatus.queuePaused && lastSeenStatus.status != "done") {
      nextCommand = "bridge dot resume";
    }
  }

  return `${whereItIs} Do not send it again. Run ${nextCommand}.`;
}

async function waitForDotReply(
  statusReading: DotStatusReading,
  timeoutMs: number,
): Promise<ChatReply> {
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
    throw new Error("Dot did not finish in time.");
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

  return reply;
}

// Adds the task and returns. A background wait starts only when something must
// happen when the task ends: --out, --on-done, or a webhook.
async function runDetachedDotAsk(
  flags: CliOptionValues,
  prompt: string,
): Promise<void> {
  const timeoutMs = readTimeout(flags.timeout);
  const noticeTargets = await readReplyNoticeTargets(flags);
  let answerPath: string | undefined;

  if (flags.out != null) {
    answerPath = await requireAnswerPath(flags.out);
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

    const reason = removeTerminalControls(getErrorReason(error));

    const queuedPromptAdvice = describeQueuedPrompt(addedTask.task, null);

    throw new Error(
      `The background wait did not start (${reason}).\n${queuedPromptAdvice}`,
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
