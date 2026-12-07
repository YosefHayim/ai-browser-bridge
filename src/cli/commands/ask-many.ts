// Asks each task in one list through the same Chrome hold as ask.
// Tasks run at the same time, at most four at once. Tasks for the same site
// wait their turn in the hold. The answers print as a JSON array in list order.

import { readFile } from "node:fs/promises";
import type { AskTarget, ChatReply } from "@/chat/ask-chatgpt.ts";
import {
  askThroughChromeHold,
  startChromeHoldIfClosed,
} from "@/chrome-hold/chrome-hold.ts";
import { getSettings } from "@/cli/settings.ts";
import { refuseSecretFiles } from "@/common/secret-file.ts";
import type { CliOptionValues } from "../parse-args.ts";
import { createHeldAsk, pickTimeout } from "./ask.ts";

export interface AskManyTask {
  prompt: string;
  provider: string;
  conversation: string | null;
  filePaths: readonly string[] | null;
}

export interface AskManyAnswer {
  provider: string;
  ok: boolean;
  reply?: string;
  conversationUrl?: string;
  error?: string;
}

const defaultAskLimit = 4;

export async function runAskMany(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const tasks = await loadAskManyTasks(positionals);

  for (const task of tasks) {
    if (task.filePaths == null) continue;

    await refuseSecretFiles(task.filePaths, flags.allowSecretFile ?? false);
  }

  const settings = await getSettings(flags);
  const timeoutMs = pickTimeout(flags.timeout);

  async function askOne(task: AskManyTask): Promise<ChatReply> {
    const target = pickAskManyTarget(task);

    const heldAsk = createHeldAsk(
      settings,
      task.prompt,
      timeoutMs,
      undefined,
      target,
      false,
    );

    const holdAnswer = await askThroughChromeHold(
      heldAsk,
      undefined,
      task.provider,
    );

    return holdAnswer.reply;
  }

  await startChromeHoldIfClosed();

  const answers = await askListedTasks(tasks, askOne);

  console.log(JSON.stringify(answers, null, 2));

  const hasFailedAnswer = answers.some(function isFailedAnswer(answer) {
    return answer.ok == false;
  });

  if (hasFailedAnswer) process.exitCode = 1;
}

// Each worker takes the next task in the list, so a slow site does not hold
// back the others. A failed task becomes a failed answer; the rest go on.
export async function askListedTasks(
  tasks: readonly AskManyTask[],
  askOne: (task: AskManyTask) => Promise<ChatReply>,
  askLimit = defaultAskLimit,
): Promise<AskManyAnswer[]> {
  const answers: AskManyAnswer[] = [];
  let nextIndex = 0;

  async function askUntilListEnds(): Promise<void> {
    while (nextIndex < tasks.length) {
      const taskIndex = nextIndex;
      const task = tasks[taskIndex];

      nextIndex += 1;

      if (task == null) continue;

      answers[taskIndex] = await askForAnswer(task, askOne);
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

async function askForAnswer(
  task: AskManyTask,
  askOne: (task: AskManyTask) => Promise<ChatReply>,
): Promise<AskManyAnswer> {
  try {
    const reply = await askOne(task);

    return {
      provider: reply.provider,
      ok: true,
      reply: reply.reply,
      conversationUrl: reply.conversationUrl,
    };
  } catch (error) {
    let message = String(error);

    if (error instanceof Error) message = error.message;

    return { provider: task.provider, ok: false, error: message };
  }
}

export async function loadAskManyTasks(
  positionals: readonly string[],
): Promise<AskManyTask[]> {
  const hasOneList = positionals.length == 1;

  if (hasOneList == false) {
    throw new Error("Pass one ask-many list.");
  }

  const taskList = positionals[0];
  const isListMissing = taskList == null || taskList.trim().length == 0;

  if (isListMissing) {
    throw new Error("Pass one ask-many list.");
  }

  const trimmedList = taskList.trim();
  const askList = await loadAskManyList(trimmedList);
  const isTaskArray = Array.isArray(askList);

  if (isTaskArray == false) {
    throw new Error("Ask-many needs a JSON array.");
  }

  const tasks: AskManyTask[] = [];
  let taskNumber = 0;

  for (const listedTask of askList) {
    taskNumber += 1;

    tasks.push(pickAskManyTask(listedTask, taskNumber));
  }

  return tasks;
}

// Inline JSON is the list. Anything that is not JSON is a path to a UTF-8 file.
async function loadAskManyList(taskList: string): Promise<unknown> {
  try {
    return JSON.parse(taskList);
  } catch {
    let askList = "";

    try {
      askList = await readFile(taskList, "utf8");
    } catch {
      throw new Error("Ask-many could not read that list.");
    }

    try {
      return JSON.parse(askList);
    } catch {
      throw new Error("Ask-many could not read that list.");
    }
  }
}

function pickAskManyTask(listedTask: unknown, taskNumber: number): AskManyTask {
  var providerName = "chatgpt";
  var conversationName: string | null = null;
  var filePaths: readonly string[] | null = null;

  const isTaskObject =
    listedTask != null &&
    typeof listedTask == "object" &&
    Array.isArray(listedTask) == false;

  if (isTaskObject == false) {
    throw new Error(`Ask-many task ${taskNumber} needs a prompt.`);
  }

  const taskFields: Record<string, unknown> = {};

  for (const [taskKey, taskField] of Object.entries(listedTask)) {
    taskFields[taskKey] = taskField;
  }

  const prompt = taskFields["prompt"];
  const hasPrompt = typeof prompt == "string" && prompt.length > 0;

  if (hasPrompt == false) {
    throw new Error(`Ask-many task ${taskNumber} needs a prompt.`);
  }

  const provider = taskFields["provider"];

  if (provider != null) {
    const isProviderName = typeof provider == "string" && provider.length > 0;

    if (isProviderName == false) {
      throw new Error(`Ask-many task ${taskNumber} needs a provider name.`);
    }

    providerName = provider;
  }

  const conversation = taskFields["conversation"];

  if (conversation != null) {
    const isConversationName =
      typeof conversation == "string" && conversation.length > 0;

    if (isConversationName == false) {
      throw new Error(
        `Ask-many task ${taskNumber} needs a conversation id or title.`,
      );
    }

    conversationName = conversation;
  }

  const listedPaths = taskFields["filePaths"];

  if (listedPaths != null) {
    filePaths = pickTaskFilePaths(listedPaths, taskNumber);
  }

  return {
    prompt,
    provider: providerName,
    conversation: conversationName,
    filePaths,
  };
}

function pickTaskFilePaths(
  listedPaths: unknown,
  taskNumber: number,
): readonly string[] | null {
  if (Array.isArray(listedPaths) == false) {
    throw new Error(
      `Ask-many task ${taskNumber} needs file paths as an array.`,
    );
  }

  const filePaths: string[] = [];

  for (const filePath of listedPaths) {
    const isFilePath = typeof filePath == "string" && filePath.length > 0;

    if (isFilePath == false) {
      throw new Error(
        `Ask-many task ${taskNumber} has a file path that is not a path.`,
      );
    }

    filePaths.push(filePath);
  }

  if (filePaths.length == 0) {
    return null;
  }

  return filePaths;
}

function pickAskManyTarget(task: AskManyTask): AskTarget {
  const target: AskTarget = {};
  const conversation = task.conversation;
  const hasConversation = conversation != null;
  const filePaths = task.filePaths;
  const hasFilePaths = filePaths != null;

  if (hasConversation) {
    target.query = conversation;
  }

  if (hasFilePaths) {
    target.tools = {
      search: false,
      image: false,
      research: false,
      filePaths,
    };
  }

  return target;
}
