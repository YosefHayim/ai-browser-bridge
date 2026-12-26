// Runs an ordered list of ChatGPT prompts in one conversation.
// Each finished prompt is saved under .bridge/ask-series, so a stopped run
// continues after the last finished prompt. Images can be saved by label.

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { pickChromeAddress } from "@/background-chrome/chrome-address.ts";
import {
  askBackgroundChrome,
  callBackgroundChrome,
} from "@/background-chrome/send-call.ts";
import { startBackgroundChromeIfClosed } from "@/background-chrome/start-process.ts";
import type { AskTarget } from "@/chat/ask-chatgpt.ts";
import { pickConversationIdFromUrl } from "@/chat/remembered-conversation.ts";
import { getSettings, type ResolvedSettings } from "@/cli/settings.ts";
import { pickErrorReason } from "@/common/error-reason.ts";
import { refuseSecretFiles } from "@/common/secret-file.ts";
import { requireChatGptCommand } from "@/providers/sites/open-site.ts";
import type { CliOptionValues } from "../parse-args.ts";
import { createAskRequest, pickTimeout } from "./ask.ts";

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

export interface FinishedPrompt {
  label: string;
  reply: string;
  files: readonly string[];
}

// ChatGPT answered this prompt, but its images are not saved yet.
export interface AnswerWaitingForImages {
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

export interface SeriesAnswer {
  reply: string;
  files: readonly string[];
}

// Image downloads retry while ChatGPT is still adding the image to the conversation.
const imageWaitMilliseconds = 60_000;
const imagePollMilliseconds = 2_000;

export async function runAskSeries(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  requireChatGptCommand("Ask-series", flags.provider);

  const listPath = pickSeriesListPath(positionals);
  const series = await loadPromptSeries(listPath);

  for (const seriesPrompt of series.prompts) {
    if (seriesPrompt.filePaths == null) {
      continue;
    }

    await refuseSecretFiles(
      seriesPrompt.filePaths,
      flags.allowSecretFile ?? false,
    );
  }

  const settings = await getSettings(flags);
  const timeoutMs = pickTimeout(flags.timeout);
  const progressPath = pickProgressPath(settings.repoPath, listPath);
  const startingConversation = flags.conversation;
  const hasStartingConversation =
    startingConversation != null && startingConversation.length > 0;

  if (flags.startNew && hasStartingConversation) {
    throw new Error("Pass either --new or --conversation.");
  }

  if (flags.startNew) {
    await rm(progressPath, { force: true });
  }

  const progress = await loadSeriesProgress(progressPath);
  const hasSavedConversation = progress.conversationId != null;
  let imageFolder: string | null = null;

  if (flags.out != null && flags.out.length > 0) {
    imageFolder = resolve(flags.out);
  }

  if (hasStartingConversation && hasSavedConversation) {
    throw new Error(
      "This list already has saved progress. Drop --conversation, or pass --new to start over.",
    );
  }

  const isCountingUnknownImages =
    hasStartingConversation && imageFolder != null;

  if (isCountingUnknownImages) {
    throw new Error(
      "--out needs a new conversation, because earlier images would be counted as new.",
    );
  }

  const keptAnswer = progress.answerWaitingForImages;
  const nextPrompt = listRemainingPrompts(series, progress)[0];

  // Images are counted in the order they were drawn, so another prompt that
  // goes first would get the images of the kept answer.
  if (keptAnswer != null && nextPrompt?.label != keptAnswer.label) {
    throw new Error(
      `The images of "${keptAnswer.label}" are not saved yet, so it must stay the next prompt in the list. Move it back, or pass --new to start over.`,
    );
  }

  async function sendPrompt(
    seriesPrompt: SeriesPrompt,
    promptText: string,
  ): Promise<string> {
    const target = pickSeriesTarget(flags, seriesPrompt);
    let conversationId: string | undefined;
    let startNew = false;

    if (progress.conversationId != null) {
      conversationId = progress.conversationId;
    } else if (hasStartingConversation) {
      target.query = startingConversation;
    } else {
      startNew = true;
    }

    const chromeAnswer = await askBackgroundChrome(
      createAskRequest(
        settings,
        promptText,
        timeoutMs,
        conversationId,
        target,
        startNew,
      ),
      undefined,
      "chatgpt",
    );

    const conversationUrl = chromeAnswer.reply.conversationUrl;
    const repliedConversationId = pickConversationIdFromUrl(conversationUrl);

    if (repliedConversationId == null) {
      throw new Error("ChatGPT did not open a conversation for this prompt.");
    }

    progress.conversationId = repliedConversationId;
    progress.conversationUrl = conversationUrl;

    return chromeAnswer.reply.reply;
  }

  async function saveImages(seriesPrompt: SeriesPrompt): Promise<string[]> {
    const imageCount = pickImageCount(flags, seriesPrompt);

    if (imageFolder == null || imageCount == 0) {
      return [];
    }

    if (progress.conversationId == null) {
      throw createProgressFailure();
    }

    try {
      const files = await saveLabeledImages(settings, {
        conversationId: progress.conversationId,
        folder: imageFolder,
        label: seriesPrompt.label,
        firstImageNumber: progress.savedImageCount + 1,
        imageCount,
      });

      progress.savedImageCount += imageCount;

      return files;
    } catch (error) {
      const reason = pickErrorReason(error);

      throw new Error(
        `The answer to "${seriesPrompt.label}" is kept, but its images were not saved. Run it again without --new to save only the images. If ChatGPT drew fewer images, set "images" for this prompt to that number in the list first. Reason: ${reason}`,
        { cause: error },
      );
    }
  }

  async function saveProgress(): Promise<void> {
    await saveSeriesProgress(progressPath, progress);
  }

  // The answer is saved before its images, so a run that stops between the two
  // never sends the same prompt again.
  async function askPrompt(
    seriesPrompt: SeriesPrompt,
    promptText: string,
  ): Promise<SeriesAnswer> {
    let answer = progress.answerWaitingForImages;

    if (answer == null) {
      const reply = await sendPrompt(seriesPrompt, promptText);

      answer = { label: seriesPrompt.label, reply };
      progress.answerWaitingForImages = answer;
      await saveProgress();
    }

    const files = await saveImages(seriesPrompt);

    progress.answerWaitingForImages = null;

    return { reply: answer.reply, files };
  }

  await startBackgroundChromeIfClosed();
  await askSeriesInOrder(series, progress, askPrompt, saveProgress);

  const project = series.project;
  const conversationId = progress.conversationId;
  const isFilingNeeded =
    project != null && conversationId != null && progress.isFiled == false;

  if (isFilingNeeded) {
    await callBackgroundChrome({
      kind: "desk",
      address: pickChromeAddress(settings, "chatgpt"),
      deskWords: ["move-conversation", conversationId, project],
    });
    progress.isFiled = true;
    await saveProgress();
  }

  const summary = {
    conversationUrl: progress.conversationUrl,
    prompts: progress.finished,
  };

  console.log(JSON.stringify(summary, null, 2));
}

// Asks each prompt that is not finished yet, in list order, and saves progress
// after each one. The first failure stops the run and keeps what finished.
export async function askSeriesInOrder(
  series: PromptSeries,
  progress: SeriesProgress,
  askPrompt: (
    seriesPrompt: SeriesPrompt,
    promptText: string,
  ) => Promise<SeriesAnswer>,
  saveProgress: () => Promise<void>,
): Promise<void> {
  for (const seriesPrompt of listRemainingPrompts(series, progress)) {
    let promptText = seriesPrompt.prompt;
    const isFirstPrompt = progress.finished.length == 0;

    if (isFirstPrompt && series.intro != null) {
      promptText = `${series.intro}\n\n${seriesPrompt.prompt}`;
    }

    try {
      const answer = await askPrompt(seriesPrompt, promptText);

      progress.finished.push({
        label: seriesPrompt.label,
        reply: answer.reply,
        files: answer.files,
      });
    } finally {
      await saveProgress();
    }
  }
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

// One image keeps the label. More images add -2, -3, and so on.
// Each name keeps the extension of the file ChatGPT saved.
export function listImageFileNames(
  label: string,
  savedPaths: readonly string[],
): string[] {
  const fileNames: string[] = [];

  for (const [imageIndex, savedPath] of savedPaths.entries()) {
    const imageNumber = imageIndex + 1;
    const extension = extname(savedPath);

    if (imageNumber == 1) {
      fileNames.push(`${label}${extension}`);
      continue;
    }

    fileNames.push(`${label}-${imageNumber}${extension}`);
  }

  return fileNames;
}

interface LabeledImageDownload {
  conversationId: string;
  folder: string;
  label: string;
  firstImageNumber: number;
  imageCount: number;
}

async function saveLabeledImages(
  settings: ResolvedSettings,
  download: LabeledImageDownload,
): Promise<string[]> {
  const imageIds: string[] = [];

  for (let offset = 0; offset < download.imageCount; offset += 1) {
    imageIds.push(`image-${download.firstImageNumber + offset}`);
  }

  const savedPaths = await downloadImagesWhenReady(settings, {
    conversationId: download.conversationId,
    folder: download.folder,
    imageIds,
  });
  const fileNames = listImageFileNames(download.label, savedPaths);
  const files: string[] = [];

  for (const [imageIndex, savedPath] of savedPaths.entries()) {
    const fileName = fileNames[imageIndex];

    if (fileName == null) {
      continue;
    }

    const labeledPath = resolve(download.folder, fileName);

    await rename(savedPath, labeledPath);
    files.push(labeledPath);
  }

  return files;
}

// The chat, the folder, and the images to save from it.
interface ImageDownload {
  conversationId: string;
  folder: string;
  imageIds: readonly string[];
}

// A new image can reach the conversation a little after the reply ends.
// The chat is named, so it saves the right images whatever tab is open.
async function downloadImagesWhenReady(
  settings: ResolvedSettings,
  download: ImageDownload,
): Promise<string[]> {
  const imageIds = download.imageIds;
  const deadline = Date.now() + imageWaitMilliseconds;

  while (true) {
    try {
      const chromeAnswer = await callBackgroundChrome({
        kind: "desk",
        address: pickChromeAddress(settings, "chatgpt"),
        deskWords: [
          "download-conversation-files",
          download.conversationId,
          download.folder,
          ...imageIds,
        ],
      });

      return pickSavedFilePaths(chromeAnswer.unparsedAnswer, imageIds);
    } catch (error) {
      const isPastDeadline = Date.now() >= deadline;

      if (isPastDeadline) {
        throw error;
      }

      await setTimeout(imagePollMilliseconds);
    }
  }
}

// The background process answers with the saved files as { id, filePath }, in
// any order.
export function pickSavedFilePaths(
  unparsedAnswer: unknown,
  imageIds: readonly string[],
): string[] {
  const savedPathById = new Map<string, string>();
  const isFileList = Array.isArray(unparsedAnswer);

  if (isFileList) {
    for (const savedFile of unparsedAnswer) {
      const isFileFields = typeof savedFile == "object" && savedFile != null;

      if (isFileFields == false) {
        continue;
      }

      const savedId = Reflect.get(savedFile, "id");
      const savedPath = Reflect.get(savedFile, "filePath");
      const hasNamedPath =
        typeof savedId == "string" && typeof savedPath == "string";

      if (hasNamedPath) {
        savedPathById.set(savedId, savedPath);
      }
    }
  }

  const savedPaths: string[] = [];

  for (const imageId of imageIds) {
    const savedPath = savedPathById.get(imageId);

    if (savedPath == null) {
      throw new Error(`ChatGPT did not save ${imageId}.`);
    }

    savedPaths.push(savedPath);
  }

  return savedPaths;
}

function pickImageCount(
  flags: CliOptionValues,
  seriesPrompt: SeriesPrompt,
): number {
  if (seriesPrompt.imageCount != null) {
    return seriesPrompt.imageCount;
  }

  if (flags.image == true) {
    return 1;
  }

  return 0;
}

function pickSeriesTarget(
  flags: CliOptionValues,
  seriesPrompt: SeriesPrompt,
): AskTarget {
  const target: AskTarget = {};

  if (flags.model != null && flags.model.length > 0) {
    target.model = flags.model;
  }

  if (flags.reasoning != null && flags.reasoning.length > 0) {
    target.reasoning = flags.reasoning;
  }

  const filePaths = seriesPrompt.filePaths;
  const isImagePrompt = pickImageCount(flags, seriesPrompt) > 0;
  const hasFilePaths = filePaths != null;

  if (isImagePrompt || hasFilePaths) {
    target.tools = { search: false, image: isImagePrompt, research: false };
  }

  if (target.tools != null && filePaths != null) {
    target.tools.filePaths = filePaths;
  }

  return target;
}

function pickSeriesListPath(positionals: readonly string[]): string {
  const listPath = positionals[0];
  const hasOneList =
    positionals.length == 1 && listPath != null && listPath.trim().length > 0;

  if (hasOneList == false || listPath == null) {
    throw new Error("Pass the path to one ask-series list file.");
  }

  return resolve(listPath.trim());
}

// Progress belongs to one list file, so two lists in one repo never mix.
export function pickProgressPath(repoPath: string, listPath: string): string {
  const listKey = createHash("sha256")
    .update(resolve(listPath))
    .digest("hex")
    .slice(0, 16);

  return join(repoPath, ".bridge", "ask-series", `${listKey}.json`);
}

export async function loadSeriesProgress(
  progressPath: string,
): Promise<SeriesProgress> {
  let savedProgress = "";

  try {
    savedProgress = await readFile(progressPath, "utf8");
  } catch {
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

  return pickSavedProgress(savedFields);
}

function pickSavedProgress(savedFields: object): SeriesProgress {
  const conversationId = Reflect.get(savedFields, "conversationId");
  const conversationUrl = Reflect.get(savedFields, "conversationUrl");
  const savedImageCount = Reflect.get(savedFields, "savedImageCount");
  const progress: SeriesProgress = {
    conversationId: null,
    conversationUrl: null,
    finished: [],
    answerWaitingForImages: pickAnswerWaitingForImages(savedFields),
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

    progress.finished.push({ label, reply, files: filePaths });
  }

  return progress;
}

// Progress saved by an older version has no such answer.
function pickAnswerWaitingForImages(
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

function createProgressFailure(): Error {
  return new Error(
    "Ask-series progress could not be read. Pass --new to start over.",
  );
}

async function saveSeriesProgress(
  progressPath: string,
  progress: SeriesProgress,
): Promise<void> {
  await mkdir(dirname(progressPath), { recursive: true });
  await createBridgeFolderIgnore(dirname(dirname(progressPath)));
  await writeFile(progressPath, `${JSON.stringify(progress, null, 2)}\n`);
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
      prompts: pickSeriesPrompts(listedSeries),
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
    project: pickOptionalWords(project, "project"),
    intro: pickOptionalWords(intro, "intro"),
    prompts: pickSeriesPrompts(listedPrompts),
  };
}

function pickOptionalWords(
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

function pickSeriesPrompts(listedPrompts: readonly unknown[]): SeriesPrompt[] {
  if (listedPrompts.length == 0) {
    throw new Error("Ask-series needs at least one prompt.");
  }

  const seriesPrompts: SeriesPrompt[] = [];
  const seenLabels = new Set<string>();
  let promptNumber = 0;

  for (const listedPrompt of listedPrompts) {
    promptNumber += 1;

    const seriesPrompt = pickSeriesPrompt(listedPrompt, promptNumber);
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

function pickSeriesPrompt(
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
    filePaths: pickPromptFilePaths(
      Reflect.get(listedPrompt, "filePaths"),
      promptNumber,
    ),
    imageCount: pickPromptImageCount(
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

function pickPromptFilePaths(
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

function pickPromptImageCount(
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
