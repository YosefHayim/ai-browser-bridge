// Reads the words of a saved task file back into a task. A file that does not
// hold exactly what a task holds is null.

import {
  type DotTask,
  type DotTaskProgress,
  type DotTaskStatus,
  type DotTaskTimes,
  dotTaskIdPattern,
  dotTaskStatusNames,
  largestPromptCharacters,
} from "@/background-chrome/dot/task.ts";
import {
  type DotAnswer,
  largestChoiceCount,
  largestMessageCount,
} from "@/chat/dot/answer.ts";
import { pickOwnField } from "@/common/own-field.ts";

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
