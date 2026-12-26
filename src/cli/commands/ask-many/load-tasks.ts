// Reads the ask-many task list, inline or from a file, and checks every task
// before anything is sent.

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { AskTarget, AskTools } from "@/chat/ask-chatgpt.ts";
import type { ChatSite } from "@/providers/sites/chat-site.ts";
import { getSiteByName } from "@/providers/sites/site-by-name.ts";
import { refuseSiteTool } from "@/providers/sites/site-capabilities.ts";

export interface AskManyTask {
  label: string | null;
  prompt: string;
  provider: string;
  startNew: boolean;
  target: AskTarget;
}

const taskFieldNames = [
  "label",
  "prompt",
  "provider",
  "new",
  "conversation",
  "model",
  "reasoning",
  "filePaths",
  "search",
  "research",
];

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

    tasks.push(parseAskManyTask(listedTask, taskNumber));
  }

  return tasks;
}

// --detach only sends, so each task must name a ChatGPT chat that bridge wait
// can read later, and nothing waits for a timeout to limit.
export function refuseUndetachableTasks(
  tasks: readonly AskManyTask[],
  timeoutMs: number | undefined,
): void {
  if (timeoutMs != null) {
    throw new Error(
      "ask-many --detach does not wait, so --timeout has nothing to limit. Pass it to bridge wait <id>.",
    );
  }

  let taskNumber = 0;

  for (const task of tasks) {
    taskNumber += 1;

    const hasChosenChat = task.startNew || task.target.query != null;
    const isDetachable = task.provider == "chatgpt" && hasChosenChat;

    if (isDetachable) {
      continue;
    }

    throw new Error(
      `ask-many --detach task ${taskNumber} needs ChatGPT and "new": true or a "conversation". Nothing was sent.`,
    );
  }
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

function parseAskManyTask(
  listedTask: unknown,
  taskNumber: number,
): AskManyTask {
  const taskFields = requireTaskFields(listedTask, taskNumber);
  const prompt = readTaskWord(taskFields, "prompt", taskNumber);

  if (prompt == null) {
    throw new Error(`Ask-many task ${taskNumber} needs a prompt.`);
  }

  const providerName = readTaskWord(taskFields, "provider", taskNumber);
  const site = getSiteByName(providerName ?? undefined);
  const startNew = readTaskSwitch(taskFields, "new", taskNumber);
  const target = parseTaskTarget(taskFields, site, { startNew, taskNumber });

  return {
    label: readTaskWord(taskFields, "label", taskNumber),
    prompt,
    provider: site.id,
    startNew,
    target,
  };
}

function requireTaskFields(
  listedTask: unknown,
  taskNumber: number,
): Record<string, unknown> {
  const isTaskObject =
    listedTask != null &&
    typeof listedTask == "object" &&
    Array.isArray(listedTask) == false;

  if (isTaskObject == false) {
    throw new Error(`Ask-many task ${taskNumber} needs a prompt.`);
  }

  const taskFields: Record<string, unknown> = {};

  for (const [taskKey, taskField] of Object.entries(listedTask)) {
    // A misspelled field would quietly ask with the wrong settings.
    const isKnownField = taskFieldNames.includes(taskKey);

    if (isKnownField == false) {
      throw new Error(
        `Ask-many task ${taskNumber} has an unknown field "${taskKey}". Use ${taskFieldNames.join(", ")}.`,
      );
    }

    taskFields[taskKey] = taskField;
  }

  return taskFields;
}

// Which chat, model and tools one task asks for.
function parseTaskTarget(
  taskFields: Record<string, unknown>,
  site: ChatSite,
  { startNew, taskNumber }: { startNew: boolean; taskNumber: number },
): AskTarget {
  const target: AskTarget = {};
  const conversation = readTaskWord(taskFields, "conversation", taskNumber);
  const model = readTaskWord(taskFields, "model", taskNumber);
  const reasoning = readTaskWord(taskFields, "reasoning", taskNumber);

  if (conversation != null) {
    if (startNew) {
      throw new Error(
        `Ask-many task ${taskNumber} has both "new" and "conversation". Pick one.`,
      );
    }

    target.query = conversation;
  }

  refuseSiteTool(site.label, site.id, "model", model != null);
  refuseSiteTool(site.label, site.id, "reasoning", reasoning != null);

  if (model != null) {
    target.model = model;
  }

  if (reasoning != null) {
    target.reasoning = reasoning;
  }

  const tools = parseTaskTools(taskFields, site, taskNumber);

  if (tools != null) {
    target.tools = tools;
  }

  return target;
}

// Files, search and research each go only to a site that has that tool, as
// in ask. Image is left out: ask-many prints text, so no picture would be saved.
function parseTaskTools(
  taskFields: Record<string, unknown>,
  site: ChatSite,
  taskNumber: number,
): AskTools | null {
  const filePaths = parseTaskFilePaths(taskFields["filePaths"], taskNumber);
  const search = readTaskSwitch(taskFields, "search", taskNumber);
  const research = readTaskSwitch(taskFields, "research", taskNumber);
  const hasFile = filePaths != null;

  refuseSiteTool(site.label, site.id, "file", hasFile);
  refuseSiteTool(site.label, site.id, "search", search);
  refuseSiteTool(site.label, site.id, "research", research);

  const hasTool = hasFile || search || research;

  if (hasTool == false) {
    return null;
  }

  const tools: AskTools = { search, image: false, research };

  if (filePaths != null) {
    tools.filePaths = filePaths;
  }

  return tools;
}

// A listed switch that is there must be true or false. A missing one is off.
function readTaskSwitch(
  taskFields: Record<string, unknown>,
  fieldName: string,
  taskNumber: number,
): boolean {
  const taskSwitch = taskFields[fieldName] ?? false;

  if (typeof taskSwitch != "boolean") {
    throw new Error(
      `Ask-many task ${taskNumber} needs "${fieldName}" as true or false.`,
    );
  }

  return taskSwitch;
}

// A listed field that is there must be a non-empty string.
function readTaskWord(
  taskFields: Record<string, unknown>,
  fieldName: string,
  taskNumber: number,
): string | null {
  const taskWord = taskFields[fieldName];

  if (taskWord == null) {
    return null;
  }

  const isTaskWord = typeof taskWord == "string" && taskWord.length > 0;

  if (isTaskWord == false) {
    throw new Error(
      `Ask-many task ${taskNumber} needs "${fieldName}" as a non-empty string.`,
    );
  }

  return taskWord;
}

// No paths, or an empty list, means no file is attached.
function parseTaskFilePaths(
  listedPaths: unknown,
  taskNumber: number,
): readonly string[] | null {
  if (listedPaths == null) {
    return null;
  }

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

    filePaths.push(resolve(filePath));
  }

  if (filePaths.length == 0) {
    return null;
  }

  return filePaths;
}
