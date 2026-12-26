// The Dot queue calls a command sends to the background Chrome process, and the
// answers the background process gives. The background process answers them
// from memory and the queue's own files. It never opens Chrome for one, so a
// command that waits can ask as often as it likes.

import {
  type DotTaskStatus,
  dotTaskIdPattern,
  dotTaskStatusNames,
} from "@/background-chrome/dot/task.ts";
import type { DotAnswer } from "@/chat/dot/answer.ts";
import { readOwnField } from "@/common/own-field.ts";

export type DotQueueAction =
  | { name: "add"; prompt: string }
  | { name: "status"; task: string }
  | { name: "list" }
  | { name: "resume" }
  | { name: "remove"; task: string }
  | { name: "clear" };

export interface AddedDotTaskAnswer {
  task: string;
  position: number;
}

// "busy": the queue cannot answer now, so the command asks again later.
export type DotStatusAnswer =
  | { kind: "busy"; reason: string }
  | { kind: "missing" }
  | {
      kind: "task";
      status: DotTaskStatus;
      queuePaused: boolean;
      pauseReason: string | null;
      answer: DotAnswer | null;
      error: string | null;
    };

export interface DotTaskSummary {
  id: string;
  status: DotTaskStatus;
  createdAt: number;
  promptStart: string;
}

export interface DotListAnswer {
  queuePaused: boolean;
  pauseReason: string | null;
  tasks: DotTaskSummary[];
}

// A task id is checked here, where it arrives, so a path or a long string never
// reaches a file name.
export function parseDotQueueAction(unparsedAction: unknown): DotQueueAction {
  const actionName = readOwnField(unparsedAction, "name");

  if (actionName == "list") {
    return { name: "list" };
  }

  if (actionName == "resume") {
    return { name: "resume" };
  }

  if (actionName == "clear") {
    return { name: "clear" };
  }

  if (actionName == "add") {
    const prompt = readOwnField(unparsedAction, "prompt");

    if (typeof prompt != "string") {
      throw new Error(
        "Background Chrome process received a Dot task without a prompt.",
      );
    }

    return { name: "add", prompt };
  }

  if (actionName == "status") {
    return { name: "status", task: parseTaskId(unparsedAction) };
  }

  if (actionName == "remove") {
    return { name: "remove", task: parseTaskId(unparsedAction) };
  }

  throw new Error(
    "Background Chrome process received a Dot action it could not read.",
  );
}

function parseTaskId(unparsedAction: unknown): string {
  const task = readOwnField(unparsedAction, "task");
  const isTaskId = typeof task == "string" && dotTaskIdPattern.test(task);

  if (isTaskId == false) {
    throw new Error(
      "Background Chrome process received a Dot task id it could not read.",
    );
  }

  return task;
}

export function parseAddedDotTaskAnswer(
  unparsedAnswer: unknown,
): AddedDotTaskAnswer {
  const task = readOwnField(unparsedAnswer, "task");
  const position = readOwnField(unparsedAnswer, "position");

  const isTaskId = typeof task == "string" && dotTaskIdPattern.test(task);

  if (isTaskId == false || typeof position != "number") {
    throw new Error(
      "Background Chrome process sent a Dot task it could not read.",
    );
  }

  return { task, position };
}

export function parseDotStatusAnswer(unparsedAnswer: unknown): DotStatusAnswer {
  const kind = readOwnField(unparsedAnswer, "kind");

  if (kind == "missing") {
    return { kind: "missing" };
  }

  if (kind == "busy") {
    const reason = readOwnField(unparsedAnswer, "reason");

    if (typeof reason != "string") {
      return unreadableStatus();
    }

    return { kind: "busy", reason };
  }

  const status = readOwnField(unparsedAnswer, "status");
  const queuePaused = readOwnField(unparsedAnswer, "queuePaused");
  const pauseReason = readOwnField(unparsedAnswer, "pauseReason");
  const answer = readOwnField(unparsedAnswer, "answer");
  const error = readOwnField(unparsedAnswer, "error");
  const isStatusKnown =
    typeof status == "string" && dotTaskStatusNames.includes(status);

  if (kind != "task" || isStatusKnown == false) {
    return unreadableStatus();
  }

  if (typeof queuePaused != "boolean") {
    return unreadableStatus();
  }

  return {
    kind: "task",
    status: status as DotTaskStatus,
    queuePaused,
    pauseReason: parseWordsOrNull(pauseReason),
    answer: parseDotAnswer(answer),
    error: parseWordsOrNull(error),
  };
}

export function parseDotListAnswer(unparsedAnswer: unknown): DotListAnswer {
  const queuePaused = readOwnField(unparsedAnswer, "queuePaused");
  const pauseReason = readOwnField(unparsedAnswer, "pauseReason");
  const listedTasks = readOwnField(unparsedAnswer, "tasks");

  if (typeof queuePaused != "boolean" || Array.isArray(listedTasks) == false) {
    throw new Error(
      "Background Chrome process sent a Dot list it could not read.",
    );
  }

  const tasks: DotTaskSummary[] = [];

  for (const listedTask of listedTasks) {
    const id = readOwnField(listedTask, "id");
    const status = readOwnField(listedTask, "status");
    const createdAt = readOwnField(listedTask, "createdAt");
    const promptStart = readOwnField(listedTask, "promptStart");
    const isSummary =
      typeof id == "string" &&
      typeof status == "string" &&
      dotTaskStatusNames.includes(status) &&
      typeof createdAt == "number" &&
      typeof promptStart == "string";

    if (isSummary == false) {
      throw new Error(
        "Background Chrome process sent a Dot list it could not read.",
      );
    }

    tasks.push({
      id,
      status: status as DotTaskStatus,
      createdAt,
      promptStart,
    });
  }

  return { queuePaused, pauseReason: parseWordsOrNull(pauseReason), tasks };
}

export function parseDotCount(
  unparsedAnswer: unknown,
  countName: string,
): number {
  const count = readOwnField(unparsedAnswer, countName);

  if (typeof count != "number") {
    throw new Error(
      "Background Chrome process sent a Dot answer it could not read.",
    );
  }

  return count;
}

function unreadableStatus(): never {
  throw new Error(
    "Background Chrome process sent a Dot status it could not read.",
  );
}

function parseWordsOrNull(candidate: unknown): string | null {
  if (typeof candidate == "string") {
    return candidate;
  }

  return null;
}

function parseDotAnswer(answerFields: unknown): DotAnswer | null {
  if (answerFields == null) {
    return null;
  }

  const words = readOwnField(answerFields, "words");
  const choices = readOwnField(answerFields, "choices");
  const messageIds = readOwnField(answerFields, "messageIds");
  const wasCut = readOwnField(answerFields, "wasCut");
  const pageUrl = readOwnField(answerFields, "pageUrl");

  if (typeof words != "string" || typeof pageUrl != "string") {
    return unreadableStatus();
  }

  if (Array.isArray(choices) == false || Array.isArray(messageIds) == false) {
    return unreadableStatus();
  }

  return {
    words,
    choices: choices.filter(isWord),
    messageIds: messageIds.filter(isWord),
    wasCut: wasCut == true,
    pageUrl,
  };
}

function isWord(candidate: unknown): candidate is string {
  return typeof candidate == "string";
}
