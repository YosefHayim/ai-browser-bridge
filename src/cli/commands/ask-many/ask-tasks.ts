// Asks the listed tasks a few at a time, and turns each reply or failure into
// that task's answer.

import type { AskRequest } from "@/background-chrome/call.ts";
import {
  askBackgroundChrome,
  askBackgroundChromeDetached,
} from "@/background-chrome/send-call.ts";
import type { ChatReply } from "@/chat/ask-chatgpt.ts";
import type { DetachedAsk } from "@/chat/detached-ask-chatgpt.ts";
import { createAskRequest } from "@/cli/commands/ask/request.ts";
import type { ResolvedSettings } from "@/cli/settings.ts";
import type { AskManyTask } from "./load-tasks.ts";

export interface AskManyAnswer {
  label?: string;
  provider: string;
  ok: boolean;
  reply?: string;
  conversationUrl?: string;
  error?: string;
}

export interface DetachedTaskAnswer {
  label?: string;
  ok: boolean;
  conversation?: string;
  url?: string;
  error?: string;
}

interface TaskAskSettings {
  settings: ResolvedSettings;
  timeoutMs: number | undefined;
  isDetached: boolean;
}

const defaultAskLimit = 4;

// Each worker takes the next task in the list, so a slow site does not hold
// back the others. Each answer lands at its task's place in the list.
export async function askListedTasks<TaskAnswer>(
  tasks: readonly AskManyTask[],
  answerTask: (task: AskManyTask) => Promise<TaskAnswer>,
  askLimit = defaultAskLimit,
): Promise<TaskAnswer[]> {
  const answers: TaskAnswer[] = [];
  let nextIndex = 0;

  async function askUntilListEnds(): Promise<void> {
    while (nextIndex < tasks.length) {
      const taskIndex = nextIndex;
      const task = tasks[taskIndex];

      nextIndex += 1;

      if (task == null) {
        continue;
      }

      answers[taskIndex] = await answerTask(task);
    }
  }

  const workers: Promise<void>[] = [];
  const workerCount = Math.min(askLimit, tasks.length);

  while (workers.length < workerCount) {
    workers.push(askUntilListEnds());
  }

  await Promise.all(workers);

  return answers;
}

function createTaskAsk(
  task: AskManyTask,
  { settings, timeoutMs, isDetached }: TaskAskSettings,
): AskRequest {
  const askRequest = createAskRequest(
    settings,
    task.prompt,
    timeoutMs,
    undefined,
    task.target,
    task.startNew,
  );

  if (isDetached) {
    askRequest.limits.detach = true;

    return askRequest;
  }

  // Only a new chat can reply in its own tab: an open chat lives in the
  // shared tab, and another site has no tab of its own.
  const repliesInOwnTab = task.provider == "chatgpt" && task.startNew;

  if (repliesInOwnTab) {
    askRequest.limits.separateTab = true;
  }

  return askRequest;
}

export async function askThroughBackgroundChrome(
  task: AskManyTask,
  askSettings: TaskAskSettings,
): Promise<ChatReply> {
  const chromeAnswer = await askBackgroundChrome(
    createTaskAsk(task, askSettings),
    undefined,
    task.provider,
  );

  return chromeAnswer.reply;
}

export async function sendThroughBackgroundChrome(
  task: AskManyTask,
  askSettings: TaskAskSettings,
): Promise<DetachedAsk> {
  return await askBackgroundChromeDetached(createTaskAsk(task, askSettings));
}

// A failed task becomes a failed answer, so the rest of the list goes on.
export async function askForAnswer(
  task: AskManyTask,
  askOne: (task: AskManyTask) => Promise<ChatReply>,
): Promise<AskManyAnswer> {
  try {
    const reply = await askOne(task);

    return {
      ...createLabelField(task),
      provider: reply.provider,
      ok: true,
      reply: reply.reply,
      conversationUrl: reply.conversationUrl,
    };
  } catch (error: unknown) {
    return {
      ...createLabelField(task),
      provider: task.provider,
      ok: false,
      error: getErrorMessage(error),
    };
  }
}

export async function sendTaskWithoutWaiting(
  task: AskManyTask,
  sendOne: (task: AskManyTask) => Promise<DetachedAsk>,
): Promise<DetachedTaskAnswer> {
  try {
    const detachedAsk = await sendOne(task);

    return {
      ...createLabelField(task),
      ok: true,
      conversation: detachedAsk.conversation,
      url: detachedAsk.url,
    };
  } catch (error: unknown) {
    return {
      ...createLabelField(task),
      ok: false,
      error: getErrorMessage(error),
    };
  }
}

// The label shows only when the task named one.
function createLabelField(task: AskManyTask): { label?: string } {
  if (task.label == null) {
    return {};
  }

  return { label: task.label };
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}
