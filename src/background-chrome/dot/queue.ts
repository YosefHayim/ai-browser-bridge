// The list of tasks waiting for Dot, saved on disk so a restart keeps them. One
// file holds one task. Only the background Chrome process writes these files,
// and only while it has the runner lock. Files that cannot be trusted are
// skipped. Prompts and answers live here and in the command's output, never in
// a log.

import { randomBytes } from "node:crypto";
import { lstat, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { ChromeAddress } from "@/background-chrome/call.ts";
import { isLoopbackCdpUrl, isPortNumber } from "@/browser/cdp-address.ts";
import {
  type DotAnswer,
  largestChoiceCount,
  largestMessageCount,
} from "@/chat/dot-answer.ts";
import { pickOwnField } from "@/common/own-field.ts";
import { writePrivateFile } from "@/common/private-file.ts";
import { createBridgeFolder } from "@/common/private-folder.ts";
import type { ReplyClock } from "@/common/wait-clock.ts";

// A task id is 12 hex characters. It is checked wherever one arrives, and a
// file is only ever named from an id the queue made itself.
export const dotTaskIdPattern = /^[0-9a-f]{12}$/;
export const largestPromptCharacters = 20_000;
export const largestWaitingTaskCount = 50;

// A file that is larger is never read. The answer limit plus the escapes JSON
// adds stay well below it.
const largestTaskFileBytes = 8 * 1024 * 1024;
const largestErrorCharacters = 500;
const settingsFileName = "queue.json";
const unreadableSettingsReason =
  "Dot queue paused: queue settings file unreadable. Run bridge dot resume to start again.";
const interruptedSendError =
  "The background Chrome process stopped while this task was being sent. It may or may not have reached Dot, so it was not sent again.";

export type DotTaskStatus =
  | "queued"
  | "sending"
  | "working"
  | "done"
  | "failed";

export const dotTaskStatusNames: readonly string[] = [
  "queued",
  "sending",
  "working",
  "done",
  "failed",
];

export interface DotTaskTimes {
  createdAt: number;
  sentAt?: number;
  endedAt?: number;
}

export interface DotTaskProgress {
  // Our message in Dot's room, known once the room shows it.
  ourMessageId?: string;
  answer?: DotAnswer;
  error?: string;
}

export interface DotTask {
  id: string;
  prompt: string;
  status: DotTaskStatus;
  times: DotTaskTimes;
  progress: DotTaskProgress;
}

// The queue as a whole. The runner sends the next task only when the queue is
// not paused and the pause between tasks is over.
export interface DotQueueSettings {
  isPaused: boolean;
  pauseReason: string | null;
  nextSendAt: number | null;
  // The Chrome the tasks were added for.
  address: ChromeAddress;
}

export interface AddedDotTask {
  task: string;
  position: number;
}

export class DotQueue {
  private readonly folder: string;
  private readonly clock: Pick<ReplyClock, "now">;
  private readonly tasks = new Map<string, DotTask>();
  private settings: DotQueueSettings = {
    isPaused: false,
    pauseReason: null,
    nextSendAt: null,
    address: {},
  };
  // Saves run one after another, so an older save never lands after a newer one.
  private lastSave: Promise<void> = Promise.resolve();

  private constructor(folder: string, clock: Pick<ReplyClock, "now">) {
    this.folder = folder;
    this.clock = clock;
  }

  static async open(
    folder: string,
    clock: Pick<ReplyClock, "now">,
  ): Promise<DotQueue> {
    await prepareDotQueueFolder(folder);

    const queue = new DotQueue(folder, clock);

    await queue.loadFiles();

    return queue;
  }

  getSettings(): DotQueueSettings {
    return { ...this.settings, address: { ...this.settings.address } };
  }

  getTask(taskId: string): DotTask | undefined {
    return this.tasks.get(taskId);
  }

  listTasks(): DotTask[] {
    const listedTasks = [...this.tasks.values()];

    return listedTasks.sort(function compareCreation(first, second) {
      const creationGap = first.times.createdAt - second.times.createdAt;

      if (creationGap != 0) {
        return creationGap;
      }

      return first.id.localeCompare(second.id);
    });
  }

  findNextQueuedTask(): DotTask | undefined {
    return this.listTasks().find(function isQueued(task) {
      return task.status == "queued";
    });
  }

  findWorkingTask(): DotTask | undefined {
    return this.listTasks().find(function isWorking(task) {
      return task.status == "working";
    });
  }

  countWaitingTasks(): number {
    return this.listTasks().filter(isWaiting).length;
  }

  async addTask(prompt: string, address: ChromeAddress): Promise<AddedDotTask> {
    const hasPrompt = prompt.trim().length > 0;

    if (hasPrompt == false) {
      throw new Error("A Dot task needs a prompt.");
    }

    const isPromptTooLong = prompt.length > largestPromptCharacters;

    if (isPromptTooLong) {
      throw new Error(
        `A Dot task prompt can have at most ${largestPromptCharacters} characters.`,
      );
    }

    const waitingCount = this.countWaitingTasks();
    const isQueueFull = waitingCount >= largestWaitingTaskCount;

    if (isQueueFull) {
      throw new Error(
        `The Dot queue already has ${largestWaitingTaskCount} waiting tasks. Wait for some to end, or run bridge dot remove.`,
      );
    }

    // Two tasks added in the same millisecond still go in the order they came.
    const newestCreatedAt = Math.max(
      0,
      ...this.listTasks().map(function getCreatedAt(listedTask) {
        return listedTask.times.createdAt;
      }),
    );
    const createdAt = Math.max(this.clock.now(), newestCreatedAt + 1);
    const task: DotTask = {
      id: randomBytes(6).toString("hex"),
      prompt,
      status: "queued",
      times: { createdAt },
      progress: {},
    };

    this.tasks.set(task.id, task);
    await this.saveTask(task);

    // The queue keeps the address of the newest task. It is saved only when it changed.
    const isAddressNew =
      JSON.stringify(address) != JSON.stringify(this.settings.address);

    if (isAddressNew) {
      await this.setAddress(address);
    }

    return { task: task.id, position: waitingCount + 1 };
  }

  // The file is saved before this returns, so the task is on disk as "sending"
  // before anything is typed into Dot.
  async markSending(taskId: string): Promise<void> {
    const task = this.requireTask(taskId, ["queued"]);

    task.status = "sending";
    task.times.sentAt = this.clock.now();
    await this.saveTask(task);
  }

  async markWorking(taskId: string, ourMessageId: string): Promise<void> {
    const task = this.requireTask(taskId, ["sending", "working"]);

    task.status = "working";
    task.progress.ourMessageId = ourMessageId;
    await this.saveTask(task);
  }

  async markDone(taskId: string, answer: DotAnswer): Promise<void> {
    const task = this.requireTask(taskId, ["sending", "working"]);

    task.status = "done";
    task.times.endedAt = this.clock.now();
    task.progress.answer = answer;
    await this.saveTask(task);
  }

  async markFailed(taskId: string, error: string): Promise<void> {
    const task = this.requireTask(taskId, ["queued", "sending", "working"]);

    task.status = "failed";
    task.times.endedAt = this.clock.now();
    task.progress.error = error.slice(0, largestErrorCharacters);
    await this.saveTask(task);
  }

  // Only a task that was never sent can be taken back.
  async removeTask(taskId: string): Promise<void> {
    this.requireTask(taskId, ["queued"]);
    this.tasks.delete(taskId);
    await this.deleteTaskFile(taskId);
  }

  // Removes the tasks that ended. A task still waiting or working stays.
  async clearEndedTasks(): Promise<number> {
    const endedTasks = this.listTasks().filter(function hasEnded(task) {
      return task.status == "done" || task.status == "failed";
    });

    for (const endedTask of endedTasks) {
      this.tasks.delete(endedTask.id);
      await this.deleteTaskFile(endedTask.id);
    }

    return endedTasks.length;
  }

  async pause(pauseReason: string): Promise<void> {
    this.settings.isPaused = true;
    this.settings.pauseReason = pauseReason.slice(0, largestErrorCharacters);
    await this.saveSettings();
  }

  async resume(): Promise<void> {
    this.settings.isPaused = false;
    this.settings.pauseReason = null;
    await this.saveSettings();
  }

  async setNextSendAt(nextSendAt: number | null): Promise<void> {
    this.settings.nextSendAt = nextSendAt;
    await this.saveSettings();
  }

  async setAddress(address: ChromeAddress): Promise<void> {
    this.settings.address = { ...address };
    await this.saveSettings();
  }

  // Waits for every save that was asked for so far.
  async waitForSaves(): Promise<void> {
    await this.lastSave;
  }

  private requireTask(
    taskId: string,
    allowedStatuses: readonly DotTaskStatus[],
  ): DotTask {
    const task = this.tasks.get(taskId);

    if (task == null) {
      throw new Error("There is no Dot task with this id.");
    }

    const isAllowed = allowedStatuses.includes(task.status);

    if (isAllowed == false) {
      throw new Error(`This Dot task is ${task.status}, so it cannot change.`);
    }

    return task;
  }

  private async loadFiles(): Promise<void> {
    const fileNames = await readdir(this.folder);

    for (const fileName of fileNames) {
      await this.loadFile(fileName);
    }

    // A task that was being sent when the background process stopped is never
    // sent again.
    for (const task of this.tasks.values()) {
      if (task.status != "sending") {
        continue;
      }

      task.status = "failed";
      task.times.endedAt = this.clock.now();
      task.progress.error = interruptedSendError;
      await this.saveTask(task);
    }
  }

  private async loadFile(fileName: string): Promise<void> {
    const filePath = join(this.folder, fileName);
    const isLeftoverSave =
      fileName.endsWith(".partial") || fileName.endsWith(".tmp");

    if (isLeftoverSave) {
      await rm(filePath, { force: true });
      return;
    }

    if (fileName == settingsFileName) {
      await this.loadSettings(filePath);
      return;
    }

    // Matches a task file name: 12 hex characters of the id, then ".json".
    const taskFileNamePattern = /^([0-9a-f]{12})\.json$/;
    const taskFileParts = taskFileNamePattern.exec(fileName);

    if (taskFileParts == null) {
      return;
    }

    const fileWords = await readTrustedFile(filePath);

    if (fileWords == null) {
      return;
    }

    const task = parseDotTaskFile(fileWords, taskFileParts[1] ?? "");

    if (task != null) {
      this.tasks.set(task.id, task);
    }
  }

  // A settings file that cannot be read may have held a pause or a pacing
  // time. The queue then starts paused, so nothing is sent until a person
  // looks at it and resumes.
  private async loadSettings(filePath: string): Promise<void> {
    const fileWords = await readTrustedFile(filePath);
    let savedSettings: DotQueueSettings | null = null;

    if (fileWords != null) {
      savedSettings = parseDotQueueSettings(fileWords);
    }

    if (savedSettings == null) {
      this.settings.isPaused = true;
      this.settings.pauseReason = unreadableSettingsReason;

      return;
    }

    this.settings = savedSettings;
  }

  private saveTask(task: DotTask): Promise<void> {
    const taskFile = {
      id: task.id,
      prompt: task.prompt,
      status: task.status,
      times: task.times,
      progress: task.progress,
    };

    return this.save(`${task.id}.json`, JSON.stringify(taskFile));
  }

  private saveSettings(): Promise<void> {
    return this.save(settingsFileName, JSON.stringify(this.settings));
  }

  private save(fileName: string, fileWords: string): Promise<void> {
    const folder = this.folder;
    const thisSave = this.lastSave.then(function saveFile() {
      return writePrivateFile(join(folder, fileName), fileWords);
    });

    // A failed save does not stop the saves after it. The caller still sees it.
    this.lastSave = thisSave.catch(function keepSavingAfterFailure() {});

    return thisSave;
  }

  private async deleteTaskFile(taskId: string): Promise<void> {
    const folder = this.folder;
    const thisDelete = this.lastSave.then(function deleteFile() {
      return rm(join(folder, `${taskId}.json`), { force: true });
    });

    this.lastSave = thisDelete.catch(function keepSavingAfterFailure() {});

    await thisDelete;
  }
}

// Makes the folder if it is missing. The folder must be a real folder, and
// only its owner can open it.
export async function prepareDotQueueFolder(folder: string): Promise<void> {
  await requireRealFolder(folder);
  await createBridgeFolder(folder);
}

function isWaiting(task: DotTask): boolean {
  return (
    task.status == "queued" ||
    task.status == "sending" ||
    task.status == "working"
  );
}

// The folder must be a real folder. A link in its place could point the saves
// somewhere else, and chmod would follow it.
async function requireRealFolder(folder: string): Promise<void> {
  let folderStats: Awaited<ReturnType<typeof lstat>>;

  try {
    folderStats = await lstat(folder);
  } catch (error: unknown) {
    const isMissing =
      error instanceof Error && "code" in error && error.code == "ENOENT";

    if (isMissing) {
      return;
    }

    throw error;
  }

  if (folderStats.isDirectory()) {
    return;
  }

  throw new Error(
    "The Dot queue folder is not a real folder. It was not used.",
  );
}

// A link, a device, or a huge file is never read.
async function readTrustedFile(filePath: string): Promise<string | null> {
  let fileStats: Awaited<ReturnType<typeof lstat>>;

  try {
    fileStats = await lstat(filePath);
  } catch {
    return null;
  }

  const isRegularFile = fileStats.isFile();
  const isSmallEnough = fileStats.size <= largestTaskFileBytes;

  if (isRegularFile == false) {
    return null;
  }

  if (isSmallEnough == false) {
    return null;
  }

  return await readFile(filePath, "utf8");
}

export function parseDotTaskFile(
  fileWords: string,
  fileTaskId: string,
): DotTask | null {
  let taskFields: unknown;

  try {
    taskFields = JSON.parse(fileWords);
  } catch {
    return null;
  }

  const id = pickOwnField(taskFields, "id");
  const prompt = pickOwnField(taskFields, "prompt");
  const status = pickOwnField(taskFields, "status");
  const times = pickTimes(pickOwnField(taskFields, "times"));
  const progress = pickProgress(pickOwnField(taskFields, "progress"));

  // The id inside the file must be the id in its name.
  const isIdOfFile = id == fileTaskId && dotTaskIdPattern.test(fileTaskId);

  if (isIdOfFile == false) {
    return null;
  }

  if (typeof prompt != "string") {
    return null;
  }

  if (prompt.length > largestPromptCharacters) {
    return null;
  }

  if (typeof status != "string") {
    return null;
  }

  if (dotTaskStatusNames.includes(status) == false) {
    return null;
  }

  if (times == null || progress == null) {
    return null;
  }

  return {
    id: fileTaskId,
    prompt,
    status: status as DotTaskStatus,
    times,
    progress,
  };
}

function pickTimes(timesFields: unknown): DotTaskTimes | null {
  const createdAt = pickOwnField(timesFields, "createdAt");
  const sentAt = pickOwnField(timesFields, "sentAt");
  const endedAt = pickOwnField(timesFields, "endedAt");

  if (typeof createdAt != "number" || Number.isFinite(createdAt) == false) {
    return null;
  }

  const times: DotTaskTimes = { createdAt };

  if (typeof sentAt == "number" && Number.isFinite(sentAt)) {
    times.sentAt = sentAt;
  }

  if (typeof endedAt == "number" && Number.isFinite(endedAt)) {
    times.endedAt = endedAt;
  }

  return times;
}

function pickProgress(progressFields: unknown): DotTaskProgress | null {
  const ourMessageId = pickOwnField(progressFields, "ourMessageId");
  const answerFields = pickOwnField(progressFields, "answer");
  const error = pickOwnField(progressFields, "error");
  const progress: DotTaskProgress = {};

  if (typeof ourMessageId == "string") {
    progress.ourMessageId = ourMessageId;
  }

  if (typeof error == "string") {
    progress.error = error;
  }

  if (answerFields != null) {
    const answer = pickAnswer(answerFields);

    if (answer == null) {
      return null;
    }

    progress.answer = answer;
  }

  return progress;
}

function pickAnswer(answerFields: unknown): DotAnswer | null {
  const words = pickOwnField(answerFields, "words");
  const choices = pickWordList(
    pickOwnField(answerFields, "choices"),
    largestChoiceCount,
  );
  const messageIds = pickWordList(
    pickOwnField(answerFields, "messageIds"),
    largestMessageCount,
  );
  const wasCut = pickOwnField(answerFields, "wasCut");
  const pageUrl = pickOwnField(answerFields, "pageUrl");

  if (typeof words != "string") {
    return null;
  }

  if (choices == null || messageIds == null) {
    return null;
  }

  if (typeof wasCut != "boolean") {
    return null;
  }

  if (typeof pageUrl != "string") {
    return null;
  }

  return { words, choices, messageIds, wasCut, pageUrl };
}

function pickWordList(
  listedWords: unknown,
  largestCount: number,
): string[] | null {
  if (Array.isArray(listedWords) == false) {
    return null;
  }

  if (listedWords.length > largestCount) {
    return null;
  }

  const words: string[] = [];

  for (const listedWord of listedWords) {
    if (typeof listedWord != "string") {
      return null;
    }

    words.push(listedWord);
  }

  return words;
}

function parseDotQueueSettings(fileWords: string): DotQueueSettings | null {
  let settingsFields: unknown;

  try {
    settingsFields = JSON.parse(fileWords);
  } catch {
    return null;
  }

  const isPaused = pickOwnField(settingsFields, "isPaused");
  const pauseReason = pickOwnField(settingsFields, "pauseReason");
  const nextSendAt = pickOwnField(settingsFields, "nextSendAt");
  const address = pickAddress(pickOwnField(settingsFields, "address"));

  if (typeof isPaused != "boolean") {
    return null;
  }

  if (address == null) {
    return null;
  }

  const settings: DotQueueSettings = {
    isPaused,
    pauseReason: null,
    nextSendAt: null,
    address,
  };

  if (typeof pauseReason == "string") {
    settings.pauseReason = pauseReason;
  }

  if (typeof nextSendAt == "number" && Number.isFinite(nextSendAt)) {
    settings.nextSendAt = nextSendAt;
  }

  return settings;
}

// The same checks the background process applies to an address in a call, so a
// file someone edited cannot point the background process at a Chrome that is
// not on this computer.
function pickAddress(addressFields: unknown): ChromeAddress | null {
  const cdpUrl = pickOwnField(addressFields, "cdpUrl");
  const debugPort = pickOwnField(addressFields, "debugPort");
  const provider = pickOwnField(addressFields, "provider");
  const address: ChromeAddress = {};

  if (typeof addressFields != "object" || addressFields == null) {
    return null;
  }

  if (cdpUrl != null) {
    const isCdpUrlLocal = typeof cdpUrl == "string" && isLoopbackCdpUrl(cdpUrl);

    if (isCdpUrlLocal == false) {
      return null;
    }

    address.cdpUrl = cdpUrl;
  }

  if (debugPort != null) {
    const isPort = typeof debugPort == "number" && isPortNumber(debugPort);

    if (isPort == false) {
      return null;
    }

    address.debugPort = debugPort;
  }

  if (typeof provider == "string") {
    address.provider = provider;
  }

  return address;
}
