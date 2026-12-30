// Keeps what an ask-series run has finished, under .bridge/ask-series, so a
// stopped run continues after the last finished prompt.

import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { getErrorReason } from "@/common/error-reason.ts";
import { isMissingFile } from "@/common/is-missing-file.ts";
import { writePrivateFile } from "@/common/private-file.ts";
import type { PromptSeries, SeriesPrompt } from "./load-prompts.ts";

interface FinishedPrompt {
  label: string;
  reply: string;
  files: readonly string[];
}

// ChatGPT answered this prompt, but its images are not saved yet.
interface AnswerWaitingForImages {
  label: string;
  reply: string;
}

export interface SeriesProgress {
  conversationId: string | null;
  conversationUrl: string | null;
  finished: FinishedPrompt[];
  answerWaitingForImages: AnswerWaitingForImages | null;
  savedImageCount: number;
  isFiled: boolean;
}

export function listRemainingPrompts(
  series: PromptSeries,
  progress: SeriesProgress,
): SeriesPrompt[] {
  const finishedLabels = new Set<string>();

  for (const finishedPrompt of progress.finished) {
    finishedLabels.add(finishedPrompt.label);
  }

  return series.prompts.filter(function isUnfinished(seriesPrompt) {
    return finishedLabels.has(seriesPrompt.label) == false;
  });
}

// Progress belongs to one list file, so two lists in one repo never mix.
export function getProgressPath(repoPath: string, listPath: string): string {
  const listKey = createHash("sha256")
    .update(resolve(listPath))
    .digest("hex")
    .slice(0, 16);

  return join(repoPath, ".bridge", "ask-series", `${listKey}.json`);
}

export async function deleteSeriesProgress(
  progressPath: string,
): Promise<void> {
  await rm(progressPath, { force: true });
}

export async function loadSeriesProgress(
  progressPath: string,
): Promise<SeriesProgress> {
  let savedProgress = "";

  try {
    savedProgress = await readFile(progressPath, "utf8");
  } catch (error: unknown) {
    // Any other trouble may hide saved answers, and starting over would send
    // their prompts again.
    if (isMissingFile(error) == false) {
      throw new Error(
        `Ask-series progress could not be read, so nothing was sent. File: ${progressPath}. Reason: ${getErrorReason(error)}`,
        { cause: error },
      );
    }

    return {
      conversationId: null,
      conversationUrl: null,
      finished: [],
      answerWaitingForImages: null,
      savedImageCount: 0,
      isFiled: false,
    };
  }

  let savedFields: unknown;

  try {
    savedFields = JSON.parse(savedProgress);
  } catch {
    throw createProgressFailure();
  }

  const isProgressObject =
    savedFields != null &&
    typeof savedFields == "object" &&
    Array.isArray(Reflect.get(savedFields, "finished"));

  if (isProgressObject == false || savedFields == null) {
    throw createProgressFailure();
  }

  return parseSavedProgress(savedFields);
}

function parseSavedProgress(savedFields: object): SeriesProgress {
  const conversationId = Reflect.get(savedFields, "conversationId");
  const conversationUrl = Reflect.get(savedFields, "conversationUrl");
  const savedImageCount = Reflect.get(savedFields, "savedImageCount");
  const progress: SeriesProgress = {
    conversationId: null,
    conversationUrl: null,
    finished: [],
    answerWaitingForImages: parseAnswerWaitingForImages(savedFields),
    savedImageCount: 0,
    isFiled: Reflect.get(savedFields, "isFiled") == true,
  };

  if (typeof conversationId == "string") {
    progress.conversationId = conversationId;
  }

  if (typeof conversationUrl == "string") {
    progress.conversationUrl = conversationUrl;
  }

  if (typeof savedImageCount == "number") {
    progress.savedImageCount = savedImageCount;
  }

  for (const finishedFields of Reflect.get(savedFields, "finished")) {
    const finishedPrompt = parseFinishedPrompt(finishedFields);

    progress.finished.push(finishedPrompt);
  }

  return progress;
}

function parseFinishedPrompt(finishedFields: unknown): FinishedPrompt {
  if (typeof finishedFields != "object" || finishedFields == null) {
    throw createProgressFailure();
  }

  const label = Reflect.get(finishedFields, "label");
  const reply = Reflect.get(finishedFields, "reply");
  const files = Reflect.get(finishedFields, "files");
  const isFinishedPrompt =
    typeof label == "string" &&
    typeof reply == "string" &&
    Array.isArray(files);

  if (isFinishedPrompt == false) {
    throw createProgressFailure();
  }

  const filePaths: string[] = [];

  for (const filePath of files) {
    if (typeof filePath != "string") {
      throw createProgressFailure();
    }

    filePaths.push(filePath);
  }

  return { label, reply, files: filePaths };
}

// Progress saved by an older version has no such answer.
function parseAnswerWaitingForImages(
  savedFields: object,
): AnswerWaitingForImages | null {
  const answerFields = Reflect.get(savedFields, "answerWaitingForImages");

  if (answerFields == null) {
    return null;
  }

  if (typeof answerFields != "object") {
    throw createProgressFailure();
  }

  const label = Reflect.get(answerFields, "label");
  const reply = Reflect.get(answerFields, "reply");

  if (typeof label != "string" || typeof reply != "string") {
    throw createProgressFailure();
  }

  return { label, reply };
}

export function createProgressFailure(): Error {
  return new Error(
    "Ask-series progress could not be read. Pass --new to start over.",
  );
}

export async function saveSeriesProgress(
  progressPath: string,
  progress: SeriesProgress,
): Promise<void> {
  await mkdir(dirname(progressPath), { recursive: true });
  await createBridgeFolderIgnore(dirname(dirname(progressPath)));
  await writePrivateFile(
    progressPath,
    `${JSON.stringify(progress, null, 2)}\n`,
  );
}

// Saved replies can hold private text, so the .bridge folder keeps itself out of Git
// even in a repository whose own .gitignore does not list it.
export async function createBridgeFolderIgnore(
  bridgeFolder: string,
): Promise<void> {
  try {
    await writeFile(join(bridgeFolder, ".gitignore"), "*\n", { flag: "wx" });
  } catch (error) {
    const isAlreadyWritten =
      error instanceof Error && Reflect.get(error, "code") == "EEXIST";

    if (isAlreadyWritten) {
      return;
    }

    throw error;
  }
}
