// The Dot queue calls a command sends to the Chrome hold, and the answers the
// hold gives. The hold answers them from memory and the queue's own files. It
// never opens Chrome for one, so a command that waits can ask as often as it likes.

import type { DotAnswer } from "@/chat/dot-answer.ts";
import { pickOwnField } from "@/common/own-field.ts";
import {
  type DotTaskStatus,
  dotTaskIdPattern,
  dotTaskStatusNames,
} from "./dot-queue.ts";

// The command line checks a task id with the same pattern, and takes it from
// this file, the one place that names the calls it may send to the hold.
export { dotTaskIdPattern };

export type DotHoldAction =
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
export function pickDotHoldAction(unparsedAction: unknown): DotHoldAction {
  const actionName = pickOwnField(unparsedAction, "name");

  if (actionName == "list") return { name: "list" };
  if (actionName == "resume") return { name: "resume" };
  if (actionName == "clear") return { name: "clear" };

  if (actionName == "add") {
    const prompt = pickOwnField(unparsedAction, "prompt");

    if (typeof prompt != "string") {
      throw new Error("Chrome hold received a Dot task without a prompt.");
    }

    return { name: "add", prompt };
  }

  if (actionName == "status") {
    return { name: "status", task: pickTaskId(unparsedAction) };
  }

  if (actionName == "remove") {
    return { name: "remove", task: pickTaskId(unparsedAction) };
  }

  throw new Error("Chrome hold received a Dot action it could not read.");
}

function pickTaskId(unparsedAction: unknown): string {
  const task = pickOwnField(unparsedAction, "task");
  const isTaskId = typeof task == "string" && dotTaskIdPattern.test(task);

  if (isTaskId == false) {
    throw new Error("Chrome hold received a Dot task id it could not read.");
  }

  return task;
}

export function pickAddedDotTaskAnswer(
  heldMessage: unknown,
): AddedDotTaskAnswer {
  const task = pickOwnField(heldMessage, "task");
  const position = pickOwnField(heldMessage, "position");

  const isTaskId = typeof task == "string" && dotTaskIdPattern.test(task);

  if (isTaskId == false || typeof position != "number") {
    throw new Error("Chrome hold sent a Dot task it could not read.");
  }

  return { task, position };
}

export function pickDotStatusAnswer(heldMessage: unknown): DotStatusAnswer {
  const kind = pickOwnField(heldMessage, "kind");

  if (kind == "missing") return { kind: "missing" };

  if (kind == "busy") {
    const reason = pickOwnField(heldMessage, "reason");

    if (typeof reason != "string") return unreadableStatus();

    return { kind: "busy", reason };
  }

  const status = pickOwnField(heldMessage, "status");
  const queuePaused = pickOwnField(heldMessage, "queuePaused");
  const pauseReason = pickOwnField(heldMessage, "pauseReason");
  const answer = pickOwnField(heldMessage, "answer");
  const error = pickOwnField(heldMessage, "error");
  const isStatusKnown =
    typeof status == "string" && dotTaskStatusNames.includes(status);

  if (kind != "task" || isStatusKnown == false) return unreadableStatus();
  if (typeof queuePaused != "boolean") return unreadableStatus();

  return {
    kind: "task",
    status: status as DotTaskStatus,
    queuePaused,
    pauseReason: pickWordsOrNull(pauseReason),
    answer: pickDotAnswer(answer),
    error: pickWordsOrNull(error),
  };
}

export function pickDotListAnswer(heldMessage: unknown): DotListAnswer {
  const queuePaused = pickOwnField(heldMessage, "queuePaused");
  const pauseReason = pickOwnField(heldMessage, "pauseReason");
  const listedTasks = pickOwnField(heldMessage, "tasks");

  if (typeof queuePaused != "boolean" || Array.isArray(listedTasks) == false) {
    throw new Error("Chrome hold sent a Dot list it could not read.");
  }

  const tasks: DotTaskSummary[] = [];

  for (const listedTask of listedTasks) {
    const id = pickOwnField(listedTask, "id");
    const status = pickOwnField(listedTask, "status");
    const createdAt = pickOwnField(listedTask, "createdAt");
    const promptStart = pickOwnField(listedTask, "promptStart");
    const isSummary =
      typeof id == "string" &&
      typeof status == "string" &&
      dotTaskStatusNames.includes(status) &&
      typeof createdAt == "number" &&
      typeof promptStart == "string";

    if (isSummary == false) {
      throw new Error("Chrome hold sent a Dot list it could not read.");
    }

    tasks.push({
      id,
      status: status as DotTaskStatus,
      createdAt,
      promptStart,
    });
  }

  return { queuePaused, pauseReason: pickWordsOrNull(pauseReason), tasks };
}

export function pickDotCount(heldMessage: unknown, countName: string): number {
  const count = pickOwnField(heldMessage, countName);

  if (typeof count != "number") {
    throw new Error("Chrome hold sent a Dot answer it could not read.");
  }

  return count;
}

function unreadableStatus(): never {
  throw new Error("Chrome hold sent a Dot status it could not read.");
}

function pickWordsOrNull(candidate: unknown): string | null {
  if (typeof candidate == "string") return candidate;

  return null;
}

function pickDotAnswer(answerFields: unknown): DotAnswer | null {
  if (answerFields == null) return null;

  const words = pickOwnField(answerFields, "words");
  const choices = pickOwnField(answerFields, "choices");
  const messageIds = pickOwnField(answerFields, "messageIds");
  const wasCut = pickOwnField(answerFields, "wasCut");
  const pageUrl = pickOwnField(answerFields, "pageUrl");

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
