// Asks each task in one list through the same Chrome hold as ask.
// One task at a time, in order, then prints the replies as a JSON array.

import { readFile } from "node:fs/promises";
import { askThroughChromeHold } from "@/browser/chrome-hold.ts";
import type { AskTarget, ChatReply } from "@/chat/ask-chatgpt.ts";
import { getSettings } from "@/settings.ts";
import type { CliOptionValues } from "../parse-args.ts";
import { createHeldAsk, pickTimeout } from "./ask.ts";

export interface FanOutTask {
  prompt: string;
  provider: string;
  conversation: string | null;
  filePaths: readonly string[] | null;
}

export async function runFanOut(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const tasks = await loadFanOutTasks(positionals);
  const settings = await getSettings(flags);
  const timeoutMs = pickTimeout(flags.timeout);

  async function askOne(task: FanOutTask): Promise<ChatReply> {
    const target = pickFanOutTarget(task);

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

  const replies = await askListedTasks(tasks, askOne);

  console.log(JSON.stringify(replies, null, 2));
}

export async function askListedTasks(
  tasks: readonly FanOutTask[],
  askOne: (task: FanOutTask) => Promise<ChatReply>,
): Promise<ChatReply[]> {
  const replies: ChatReply[] = [];

  for (const task of tasks) {
    const reply = await askOne(task);

    replies.push(reply);
  }

  return replies;
}

export async function loadFanOutTasks(
  positionals: readonly string[],
): Promise<FanOutTask[]> {
  const hasOneList = positionals.length == 1;

  if (hasOneList == false) {
    throw new Error("Pass one fan-out list.");
  }

  const taskList = positionals[0];
  const isListMissing = taskList == null || taskList.trim().length == 0;

  if (isListMissing) {
    throw new Error("Pass one fan-out list.");
  }

  const trimmedList = taskList.trim();
  const fanOutList = await loadFanOutList(trimmedList);
  const isTaskArray = Array.isArray(fanOutList);

  if (isTaskArray == false) {
    throw new Error("Fan-out needs a JSON array.");
  }

  const tasks: FanOutTask[] = [];
  let taskNumber = 0;

  for (const listedTask of fanOutList) {
    taskNumber += 1;

    tasks.push(pickFanOutTask(listedTask, taskNumber));
  }

  return tasks;
}

// Inline JSON is the list. Anything that is not JSON is a path to a UTF-8 file.
async function loadFanOutList(taskList: string): Promise<unknown> {
  try {
    return JSON.parse(taskList);
  } catch {
    return loadFanOutFile(taskList);
  }
}

async function loadFanOutFile(listPath: string): Promise<unknown> {
  let fanOutList: string;

  try {
    fanOutList = await readFile(listPath, "utf8");
  } catch {
    throw new Error("Fan-out could not read that list.");
  }

  try {
    return JSON.parse(fanOutList);
  } catch {
    throw new Error("Fan-out could not read that list.");
  }
}

function pickFanOutTask(listedTask: unknown, taskNumber: number): FanOutTask {
  var providerName = "chatgpt";
  var conversationName: string | null = null;
  var filePaths: readonly string[] | null = null;

  const isTaskObject =
    listedTask != null &&
    typeof listedTask == "object" &&
    Array.isArray(listedTask) == false;

  if (isTaskObject == false) {
    throw new Error(`Fan-out task ${taskNumber} needs a prompt.`);
  }

  const taskFields: Record<string, unknown> = {};

  for (const [taskKey, taskField] of Object.entries(listedTask)) {
    taskFields[taskKey] = taskField;
  }

  const prompt = taskFields["prompt"];
  const hasPrompt = typeof prompt == "string" && prompt.length > 0;

  if (hasPrompt == false) {
    throw new Error(`Fan-out task ${taskNumber} needs a prompt.`);
  }

  const provider = taskFields["provider"];

  if (provider != null) {
    const isProviderName = typeof provider == "string" && provider.length > 0;

    if (isProviderName == false) {
      throw new Error(`Fan-out task ${taskNumber} needs a provider name.`);
    }

    providerName = provider;
  }

  const conversation = taskFields["conversation"];

  if (conversation != null) {
    const isConversationName =
      typeof conversation == "string" && conversation.length > 0;

    if (isConversationName == false) {
      throw new Error(
        `Fan-out task ${taskNumber} needs a conversation id or title.`,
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
    throw new Error(`Fan-out task ${taskNumber} needs file paths as an array.`);
  }

  const filePaths: string[] = [];

  for (const filePath of listedPaths) {
    const isFilePath = typeof filePath == "string" && filePath.length > 0;

    if (isFilePath == false) {
      throw new Error(
        `Fan-out task ${taskNumber} has a file path that is not a path.`,
      );
    }

    filePaths.push(filePath);
  }

  if (filePaths.length == 0) {
    return null;
  }

  return filePaths;
}

function pickFanOutTarget(task: FanOutTask): AskTarget {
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
