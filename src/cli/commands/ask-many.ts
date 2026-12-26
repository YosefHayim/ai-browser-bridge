// Asks each task in one list through the same background Chrome process as ask.
// Tasks run at the same time, at most four at once. A new ChatGPT task gets its
// own tab, so up to three ChatGPT chats can reply at once; other tasks for the
// same site wait their turn in the background process. With --detach, each
// ChatGPT task is only sent, and its conversation id prints. Answers print as a
// JSON array in list order. With --out <folder>, each answer is saved as
// <label>.md and only a short summary of each task prints.

import type { Stats } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { AskRequest } from "@/background-chrome/call.ts";
import {
  askBackgroundChrome,
  askBackgroundChromeDetached,
} from "@/background-chrome/send-call.ts";
import { startBackgroundChromeIfClosed } from "@/background-chrome/start-process.ts";
import type { AskTarget, AskTools, ChatReply } from "@/chat/ask-chatgpt.ts";
import type { DetachedAsk } from "@/chat/detached-ask-chatgpt.ts";
import { getSettings } from "@/cli/settings.ts";
import { writePrivateFile } from "@/common/private-file.ts";
import { createPrivateFolder } from "@/common/private-folder.ts";
import { refuseSecretFiles } from "@/common/secret-file.ts";
import { removeControlCharacters } from "@/common/terminal-controls.ts";
import type { ChatSite } from "@/providers/sites/chat-site.ts";
import { openNamedSite } from "@/providers/sites/open-site.ts";
import { refuseSiteTool } from "@/providers/sites/site-capabilities.ts";
import type { CliOptionValues } from "../parse-args.ts";
import { createAskRequest, pickTimeout } from "./ask.ts";

export interface AskManyTask {
  label: string | null;
  prompt: string;
  provider: string;
  startNew: boolean;
  target: AskTarget;
}

export interface AskManyAnswer {
  label?: string;
  provider: string;
  ok: boolean;
  reply?: string;
  conversationUrl?: string;
  error?: string;
}

// What prints for a task whose answer was saved in a folder.
export interface SavedAnswerSummary {
  label: string;
  provider: string;
  ok: boolean;
  file?: string;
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

const defaultAskLimit = 4;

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

export async function runAskMany(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const tasks = await loadAskManyTasks(positionals);
  const isDetached = flags.detach == true;
  const timeoutMs = pickTimeout(flags.timeout);

  if (isDetached) {
    refuseUndetachableTasks(tasks, timeoutMs);
  }

  const answerFolder = pickAnswerFolder(flags.out, isDetached);

  if (answerFolder != null) {
    await prepareAnswerFolder(tasks, answerFolder);
  }

  for (const task of tasks) {
    const filePaths = task.target.tools?.filePaths;

    if (filePaths == null) {
      continue;
    }

    await refuseSecretFiles(filePaths, flags.allowSecretFile ?? false);
  }

  const settings = await getSettings(flags);

  function createTaskAsk(task: AskManyTask): AskRequest {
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

  async function askOne(task: AskManyTask): Promise<ChatReply> {
    const chromeAnswer = await askBackgroundChrome(
      createTaskAsk(task),
      undefined,
      task.provider,
    );

    return chromeAnswer.reply;
  }

  async function sendOne(task: AskManyTask): Promise<DetachedAsk> {
    return await askBackgroundChromeDetached(createTaskAsk(task));
  }

  await startBackgroundChromeIfClosed();

  let answers: AskManyAnswer[] | DetachedTaskAnswer[];

  if (isDetached) {
    answers = await askListedTasks(
      tasks,
      function answerSentTask(task: AskManyTask) {
        return sendForAnswer(task, sendOne);
      },
    );
  } else {
    const askedAnswers = await askListedTasks(
      tasks,
      function answerAskedTask(task: AskManyTask) {
        return askForAnswer(task, askOne);
      },
    );

    if (answerFolder != null) {
      const savedAnswers = await saveAnswersInFolder(
        tasks,
        askedAnswers,
        answerFolder,
      );

      console.log(JSON.stringify(savedAnswers, null, 2));
      process.exitCode = pickExitCode(savedAnswers);
      return;
    }

    answers = askedAnswers;
  }

  console.log(JSON.stringify(answers, null, 2));
  process.exitCode = pickExitCode(answers);
}

function pickExitCode(answers: readonly { ok: boolean }[]): number {
  const hasFailedAnswer = answers.some(function isFailedAnswer(answer) {
    return answer.ok == false;
  });

  if (hasFailedAnswer) {
    return 1;
  }

  return 0;
}

// --out is the folder that holds one file per answer. --detach has no answer to save.
function pickAnswerFolder(
  outFlag: string | undefined,
  isDetached: boolean,
): string | null {
  if (outFlag == null) {
    return null;
  }

  if (isDetached) {
    throw new Error(
      "ask-many --out saves replies, and --detach does not wait for them. Use one or the other.",
    );
  }

  return resolve(outFlag);
}

// The labels become file names, so they are checked before anything is sent.
export async function prepareAnswerFolder(
  tasks: readonly AskManyTask[],
  answerFolder: string,
): Promise<void> {
  checkAnswerLabels(tasks);

  await createPrivateFolder(answerFolder);
  await refuseLabelsNamingFolders(tasks, answerFolder);
}

// Letters (with their accent marks) and digits of any language, spaces, - and _, up to 100 characters.
const answerLabelPattern = /^[\p{L}\p{M}\p{N} _-]{1,100}$/u;
// Windows cannot create a file with one of these names, with or without ".md".
const windowsReservedNamePattern = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/;
// Most disks allow 255 bytes in a file name. This leaves room for ".md" and the
// temporary ".<id>.partial" ending the private-file helper adds while it writes.
const largestLabelBytes = 200;

// The file name a label makes: <label>.md, without the spaces around the label.
export function getAnswerFileName(label: string): string {
  return `${label.trim()}.md`;
}

// With --out, each task needs its own label that is safe as a file name.
export function checkAnswerLabels(tasks: readonly AskManyTask[]): void {
  const seenLabels = new Set<string>();
  let taskNumber = 0;

  for (const task of tasks) {
    taskNumber += 1;

    const label = task.label;

    if (label == null) {
      throw new Error(
        `ask-many --out needs a "label" on every task. Task ${taskNumber} has none. Nothing was sent.`,
      );
    }

    const trimmedLabel = label.trim();
    const isAllowedLabel = answerLabelPattern.test(trimmedLabel);

    const labelBytes = new TextEncoder().encode(trimmedLabel).length;
    const isLabelTooLong = labelBytes > largestLabelBytes;

    if (!isAllowedLabel || isLabelTooLong) {
      throw new Error(
        `ask-many --out label "${label}" on task ${taskNumber} cannot be a file name. Use 1 to 100 letters, digits, spaces, - or _, at most ${largestLabelBytes} bytes. Nothing was sent.`,
      );
    }

    // A case-insensitive disk keeps "A.md" and "a.md" as one file, and some
    // disks store the same letter in two Unicode forms.
    const labelKey = trimmedLabel.normalize("NFC").toLowerCase();
    // Windows also reserves "COM¹" and the like, which NFKC turns into "com1".
    const isReservedName = windowsReservedNamePattern.test(
      labelKey.normalize("NFKC"),
    );

    if (isReservedName) {
      throw new Error(
        `ask-many --out label "${label}" on task ${taskNumber} is a name Windows reserves. Pick another. Nothing was sent.`,
      );
    }

    const isRepeated = seenLabels.has(labelKey);

    if (isRepeated) {
      throw new Error(
        `ask-many --out label "${label}" is used twice (task ${taskNumber}). Each label becomes one file. Nothing was sent.`,
      );
    }

    seenLabels.add(labelKey);
  }
}

// An existing file is overwritten, but a folder in its place cannot be.
async function refuseLabelsNamingFolders(
  tasks: readonly AskManyTask[],
  answerFolder: string,
): Promise<void> {
  for (const task of tasks) {
    const fileName = getAnswerFileName(task.label ?? "");
    let existingPath: Stats | null = null;

    try {
      existingPath = await lstat(join(answerFolder, fileName));
    } catch {
      continue;
    }

    if (existingPath.isDirectory()) {
      throw new Error(
        `ask-many --out cannot save ${fileName}: a folder with that name is in ${answerFolder}. Nothing was sent.`,
      );
    }
  }
}

// Each reply goes to <folder>/<label>.md. The summary names the file instead of
// holding the reply, so a long list never floods the terminal.
async function saveAnswersInFolder(
  tasks: readonly AskManyTask[],
  answers: readonly AskManyAnswer[],
  answerFolder: string,
): Promise<SavedAnswerSummary[]> {
  const summaries: SavedAnswerSummary[] = [];

  for (const [taskIndex, answer] of answers.entries()) {
    const label = tasks[taskIndex]?.label ?? "";

    summaries.push(await saveAnswerInFolder(label, answer, answerFolder));
  }

  return summaries;
}

export async function saveAnswerInFolder(
  label: string,
  answer: AskManyAnswer,
  answerFolder: string,
): Promise<SavedAnswerSummary> {
  let isSaved = answer.ok;
  let saveFailure: string | undefined;
  let filePath: string | undefined;
  let unsavedReply: string | undefined;

  if (answer.reply != null) {
    filePath = join(answerFolder, getAnswerFileName(label));

    try {
      await writePrivateFile(
        filePath,
        `${removeControlCharacters(answer.reply)}\n`,
      );
    } catch (error: unknown) {
      isSaved = false;
      filePath = undefined;
      unsavedReply = answer.reply;
      saveFailure = `Could not save the reply: ${pickErrorMessage(error)}`;
    }
  }

  const summary: SavedAnswerSummary = {
    label,
    provider: answer.provider,
    ok: isSaved,
  };

  if (filePath != null) {
    summary.file = filePath;
  }

  // A reply that could not be saved stays in the summary, so it is not lost.
  if (unsavedReply != null) {
    summary.reply = unsavedReply;
  }

  if (answer.conversationUrl != null) {
    summary.conversationUrl = answer.conversationUrl;
  }

  if (saveFailure != null) {
    summary.error = saveFailure;
  }

  if (saveFailure == null && answer.error != null) {
    summary.error = answer.error;
  }

  return summary;
}

// --detach only sends, so each task must name a ChatGPT chat that bridge wait
// can read later, and nothing waits for a timeout to limit.
function refuseUndetachableTasks(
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

// A failed task becomes a failed answer, so the rest of the list goes on.
export async function askForAnswer(
  task: AskManyTask,
  askOne: (task: AskManyTask) => Promise<ChatReply>,
): Promise<AskManyAnswer> {
  try {
    const reply = await askOne(task);

    return {
      ...pickLabelField(task),
      provider: reply.provider,
      ok: true,
      reply: reply.reply,
      conversationUrl: reply.conversationUrl,
    };
  } catch (error: unknown) {
    return {
      ...pickLabelField(task),
      provider: task.provider,
      ok: false,
      error: pickErrorMessage(error),
    };
  }
}

export async function sendForAnswer(
  task: AskManyTask,
  sendOne: (task: AskManyTask) => Promise<DetachedAsk>,
): Promise<DetachedTaskAnswer> {
  try {
    const detachedAsk = await sendOne(task);

    return {
      ...pickLabelField(task),
      ok: true,
      conversation: detachedAsk.conversation,
      url: detachedAsk.url,
    };
  } catch (error: unknown) {
    return {
      ...pickLabelField(task),
      ok: false,
      error: pickErrorMessage(error),
    };
  }
}

// The label shows only when the task named one.
function pickLabelField(task: AskManyTask): { label?: string } {
  if (task.label == null) {
    return {};
  }

  return { label: task.label };
}

function pickErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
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

  const prompt = pickTaskWord(taskFields, "prompt", taskNumber);

  if (prompt == null) {
    throw new Error(`Ask-many task ${taskNumber} needs a prompt.`);
  }

  const providerName = pickTaskWord(taskFields, "provider", taskNumber);
  const site = openNamedSite(providerName ?? undefined);
  const startNew = pickTaskSwitch(taskFields, "new", taskNumber);

  const target: AskTarget = {};
  const conversation = pickTaskWord(taskFields, "conversation", taskNumber);
  const model = pickTaskWord(taskFields, "model", taskNumber);
  const reasoning = pickTaskWord(taskFields, "reasoning", taskNumber);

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

  const tools = pickTaskTools(taskFields, site, taskNumber);

  if (tools != null) {
    target.tools = tools;
  }

  return {
    label: pickTaskWord(taskFields, "label", taskNumber),
    prompt,
    provider: site.id,
    startNew,
    target,
  };
}

// Files, search and research each go only to a site that has that tool, as
// in ask. Image is left out: ask-many prints text, so no picture would be saved.
function pickTaskTools(
  taskFields: Record<string, unknown>,
  site: ChatSite,
  taskNumber: number,
): AskTools | null {
  const filePaths = pickTaskFilePaths(taskFields["filePaths"], taskNumber);
  const search = pickTaskSwitch(taskFields, "search", taskNumber);
  const research = pickTaskSwitch(taskFields, "research", taskNumber);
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
function pickTaskSwitch(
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
function pickTaskWord(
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
function pickTaskFilePaths(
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
