// Reads the prompt list of an ask-series run and checks every prompt in it.

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

export interface SeriesPrompt {
  label: string;
  prompt: string;
  filePaths: readonly string[] | null;
  imageCount: number | null;
}

export interface PromptSeries {
  project: string | null;
  intro: string | null;
  prompts: readonly SeriesPrompt[];
}

export async function loadPromptSeries(
  listPath: string,
): Promise<PromptSeries> {
  let listedSeries: unknown;

  try {
    listedSeries = JSON.parse(await readFile(listPath, "utf8"));
  } catch {
    throw new Error("Ask-series could not read that list.");
  }

  if (Array.isArray(listedSeries)) {
    return {
      project: null,
      intro: null,
      prompts: parseSeriesPrompts(listedSeries),
    };
  }

  if (typeof listedSeries != "object" || listedSeries == null) {
    throw new Error("Ask-series needs a JSON array or an object with prompts.");
  }

  const project = Reflect.get(listedSeries, "project");
  const intro = Reflect.get(listedSeries, "intro");
  const listedPrompts = Reflect.get(listedSeries, "prompts");

  if (Array.isArray(listedPrompts) == false) {
    throw new Error("Ask-series needs a JSON array or an object with prompts.");
  }

  return {
    project: parseOptionalWords(project, "project"),
    intro: parseOptionalWords(intro, "intro"),
    prompts: parseSeriesPrompts(listedPrompts),
  };
}

function parseOptionalWords(
  listedWords: unknown,
  fieldName: string,
): string | null {
  if (listedWords == null) {
    return null;
  }

  const hasWords =
    typeof listedWords == "string" && listedWords.trim().length > 0;

  if (hasWords == false) {
    throw new Error(`Ask-series ${fieldName} needs words.`);
  }

  return listedWords.trim();
}

function parseSeriesPrompts(listedPrompts: readonly unknown[]): SeriesPrompt[] {
  if (listedPrompts.length == 0) {
    throw new Error("Ask-series needs at least one prompt.");
  }

  const seriesPrompts: SeriesPrompt[] = [];
  const seenLabels = new Set<string>();
  let promptNumber = 0;

  for (const listedPrompt of listedPrompts) {
    promptNumber += 1;

    const seriesPrompt = parseSeriesPrompt(listedPrompt, promptNumber);
    const isLabelRepeated = seenLabels.has(seriesPrompt.label);

    if (isLabelRepeated) {
      throw new Error(
        `Ask-series prompt ${promptNumber} repeats the label ${seriesPrompt.label}.`,
      );
    }

    seenLabels.add(seriesPrompt.label);
    seriesPrompts.push(seriesPrompt);
  }

  return seriesPrompts;
}

function parseSeriesPrompt(
  listedPrompt: unknown,
  promptNumber: number,
): SeriesPrompt {
  const isPromptObject =
    listedPrompt != null &&
    typeof listedPrompt == "object" &&
    Array.isArray(listedPrompt) == false;

  if (isPromptObject == false) {
    throw new Error(
      `Ask-series prompt ${promptNumber} needs a label and a prompt.`,
    );
  }

  const label = Reflect.get(listedPrompt, "label");
  const prompt = Reflect.get(listedPrompt, "prompt");
  const hasLabelAndPrompt =
    typeof label == "string" &&
    typeof prompt == "string" &&
    prompt.trim().length > 0;

  if (hasLabelAndPrompt == false) {
    throw new Error(
      `Ask-series prompt ${promptNumber} needs a label and a prompt.`,
    );
  }

  const isFileNameLabel = isSafeFileLabel(label);

  if (isFileNameLabel == false) {
    throw new Error(
      `Ask-series prompt ${promptNumber} needs a label of letters, digits, - or _.`,
    );
  }

  return {
    label,
    prompt,
    filePaths: parsePromptFilePaths(
      Reflect.get(listedPrompt, "filePaths"),
      promptNumber,
    ),
    imageCount: parsePromptImageCount(
      Reflect.get(listedPrompt, "images"),
      promptNumber,
    ),
  };
}

// Labels become file names, so only letters, digits, - and _ are allowed.
export function isSafeFileLabel(label: string): boolean {
  if (label.length == 0) {
    return false;
  }

  for (const character of label) {
    const isLetter =
      (character >= "a" && character <= "z") ||
      (character >= "A" && character <= "Z");
    const isDigit = character >= "0" && character <= "9";
    const isJoiner = character == "-" || character == "_";

    if (isLetter || isDigit || isJoiner) {
      continue;
    }

    return false;
  }

  return true;
}

function parsePromptFilePaths(
  listedPaths: unknown,
  promptNumber: number,
): readonly string[] | null {
  if (listedPaths == null) {
    return null;
  }

  if (Array.isArray(listedPaths) == false) {
    throw new Error(
      `Ask-series prompt ${promptNumber} needs file paths as an array.`,
    );
  }

  const filePaths: string[] = [];

  for (const filePath of listedPaths) {
    const isFilePath = typeof filePath == "string" && filePath.length > 0;

    if (isFilePath == false) {
      throw new Error(
        `Ask-series prompt ${promptNumber} has a file path that is not a path.`,
      );
    }

    filePaths.push(resolve(filePath));
  }

  if (filePaths.length == 0) {
    return null;
  }

  return filePaths;
}

function parsePromptImageCount(
  listedCount: unknown,
  promptNumber: number,
): number | null {
  if (listedCount == null) {
    return null;
  }

  const isImageCount =
    typeof listedCount == "number" &&
    Number.isInteger(listedCount) &&
    listedCount >= 0;

  if (isImageCount == false) {
    throw new Error(
      `Ask-series prompt ${promptNumber} needs images as a whole number.`,
    );
  }

  return listedCount;
}
