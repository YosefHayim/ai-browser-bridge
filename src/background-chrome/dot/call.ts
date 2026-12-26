// The Dot queue calls a command sends to the background Chrome process, and the
// answers the background process gives. The background process answers them
// from memory and the queue's own files. It never opens Chrome for one, so a
// command that waits can ask as often as it likes.

import {
  type DotTaskStatus,
  dotTaskIdPattern,
  dotTaskStatusNames,
} from "@/background-chrome/dot/queue.ts";
import type { DotAnswer } from "@/chat/dot-answer.ts";
import { pickOwnField } from "@/common/own-field.ts";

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
export function pickDotQueueAction(unparsedAction: unknown): DotQueueAction {
  const actionName = pickOwnField(unparsedAction, "name");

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
    const prompt = pickOwnField(unparsedAction, "prompt");

    if (typeof prompt != "string") {
      throw new Error(
        "Background Chrome process received a Dot task without a prompt.",
      );
    }

    return { name: "add", prompt };
  }

  if (actionName == "status") {
    return { name: "status", task: pickTaskId(unparsedAction) };
  }

  if (actionName == "remove") {
    return { name: "remove", task: pickTaskId(unparsedAction) };
  }

  throw new Error(
    "Background Chrome process received a Dot action it could not read.",
  );
}

function pickTaskId(unparsedAction: unknown): string {
  const task = pickOwnField(unparsedAction, "task");
  const isTaskId = typeof task == "string" && dotTaskIdPattern.test(task);

  if (isTaskId == false) {
    throw new Error(
      "Background Chrome process received a Dot task id it could not read.",
    );
  }

  return task;
}

export function pickAddedDotTaskAnswer(
  unparsedAnswer: unknown,
): AddedDotTaskAnswer {
  const task = pickOwnField(unparsedAnswer, "task");
  const position = pickOwnField(unparsedAnswer, "position");

  const isTaskId = typeof task == "string" && dotTaskIdPattern.test(task);

  if (isTaskId == false || typeof position != "number") {
    throw new Error(
      "Background Chrome process sent a Dot task it could not read.",
    );
  }

  return { task, position };
}

export function pickDotStatusAnswer(unparsedAnswer: unknown): DotStatusAnswer {
  const kind = pickOwnField(unparsedAnswer, "kind");

  if (kind == "missing") {
    return { kind: "missing" };
  }

  if (kind == "busy") {
    const reason = pickOwnField(unparsedAnswer, "reason");

    if (typeof reason != "string") {
      return unreadableStatus();
    }

    return { kind: "busy", reason };
  }

  const status = pickOwnField(unparsedAnswer, "status");
  const queuePaused = pickOwnField(unparsedAnswer, "queuePaused");
  const pauseReason = pickOwnField(unparsedAnswer, "pauseReason");
  const answer = pickOwnField(unparsedAnswer, "answer");
  const error = pickOwnField(unparsedAnswer, "error");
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
    pauseReason: pickWordsOrNull(pauseReason),
    answer: pickDotAnswer(answer),
    error: pickWordsOrNull(error),
  };
}

export function pickDotListAnswer(unparsedAnswer: unknown): DotListAnswer {
  const queuePaused = pickOwnField(unparsedAnswer, "queuePaused");
  const pauseReason = pickOwnField(unparsedAnswer, "pauseReason");
  const listedTasks = pickOwnField(unparsedAnswer, "tasks");

  if (typeof queuePaused != "boolean" || Array.isArray(listedTasks) == false) {
    throw new Error(
      "Background Chrome process sent a Dot list it could not read.",
    );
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

  return { queuePaused, pauseReason: pickWordsOrNull(pauseReason), tasks };
}

export function pickDotCount(
  unparsedAnswer: unknown,
  countName: string,
): number {
  const count = pickOwnField(unparsedAnswer, countName);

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

function pickWordsOrNull(candidate: unknown): string | null {
  if (typeof candidate == "string") {
    return candidate;
  }

  return null;
}

function pickDotAnswer(answerFields: unknown): DotAnswer | null {
  if (answerFields == null) {
    return null;
  }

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
