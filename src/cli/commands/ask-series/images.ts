// Waits for the images ChatGPT drew, downloads them and names them by label.

import { rename } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { readChromeAddress } from "@/background-chrome/chrome-address.ts";
import { callBackgroundChrome } from "@/background-chrome/send-call.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import type { ResolvedSettings } from "@/cli/settings.ts";
import { saveAsNewFile } from "@/common/save-as-new-file.ts";
import type { SeriesPrompt } from "./load-prompts.ts";

// Image downloads retry while ChatGPT is still adding the image to the conversation.
const imageWaitMilliseconds = 60_000;
const imagePollMilliseconds = 2_000;

export function getImageCount(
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

export async function saveLabeledImages(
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

    const wantedPath = resolve(download.folder, fileName);

    // A label such as "image-1" can be the name the file already has.
    if (wantedPath == savedPath) {
      files.push(savedPath);
      continue;
    }

    const labeledPath = await saveAsNewFile(
      wantedPath,
      async function nameImage(freePath) {
        await rename(savedPath, freePath);
      },
    );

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
        address: readChromeAddress(settings, "chatgpt"),
        deskWords: [
          "download-conversation-files",
          download.conversationId,
          download.folder,
          ...imageIds,
        ],
      });

      return parseSavedFilePaths(chromeAnswer.unparsedAnswer, imageIds);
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
export function parseSavedFilePaths(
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
