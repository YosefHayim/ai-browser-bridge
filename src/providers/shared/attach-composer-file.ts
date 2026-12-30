// Attaches local files to the open composer, one after the next.
// The page's file input can stay hidden. The page must show each name once more
// than before, and only then comes the next file.

import { access } from "node:fs/promises";
import { basename } from "node:path";
import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const fileFieldSelector = 'input[type="file"]';

export async function attachComposerFile(
  page: ChromeTab,
  filePaths: readonly string[],
  label: string,
): Promise<void> {
  for (const filePath of filePaths) {
    await attachOneComposerFile(page, filePath, label);
  }
}

async function attachOneComposerFile(
  page: ChromeTab,
  filePath: string,
  label: string,
): Promise<void> {
  try {
    await access(filePath);
  } catch {
    throw new Error(`${label} file was not found: ${filePath}`);
  }

  const fileName = basename(filePath);
  const earlierMentions = await page.evaluate(countFileMentions, fileName);
  const attached = await page.setInputFiles(fileFieldSelector, [filePath]);

  if (attached == false) {
    throw new Error(`${label} file input was not found.`);
  }

  const deadline = Date.now() + 2_000;

  while (Date.now() < deadline) {
    const mentions = await page.evaluate(countFileMentions, fileName);

    if (mentions.unsupportedNotices > earlierMentions.unsupportedNotices) {
      throw new Error(
        `${label} rejected this file type. Attach a PNG, JPG, WebP, GIF, or PDF.`,
      );
    }

    if (mentions.tooSmallNotices > earlierMentions.tooSmallNotices) {
      throw new Error(`${label} rejected the file because it is too small.`);
    }

    if (mentions.fileNames > earlierMentions.fileNames) {
      return;
    }

    await setTimeout(200);
  }

  if (earlierMentions.fileNames > 0) {
    throw new Error(
      `${label} did not show the attached file. The page already named it before, so ${fileName} may already be attached. Remove it from the message box, then ask again.`,
    );
  }

  throw new Error(`${label} did not show the attached file.`);
}

// An old message can name the same file or talk about a refused one. Only a
// mention that was not there before the file was set is about this file.
interface FileMentions {
  fileNames: number;
  unsupportedNotices: number;
  tooSmallNotices: number;
}

function countFileMentions(fileName: string): FileMentions {
  // Playwright serializes this function into the page, so it stays self-contained.
  const pageWords = document.body?.textContent ?? "";
  // Splitting at the name gives one more part than there are names.
  let fileNames = pageWords.split(fileName).length - 1;

  const images = document.querySelectorAll("img");

  for (const image of images) {
    const alt = image.getAttribute("alt") ?? "";

    if (alt.includes(fileName)) {
      fileNames += 1;
    }
  }

  const labelNodes = document.querySelectorAll("[title], [aria-label]");

  for (const labelNode of labelNodes) {
    const title = labelNode.getAttribute("title") ?? "";
    const label = labelNode.getAttribute("aria-label") ?? "";

    if (title.includes(fileName) || label.includes(fileName)) {
      fileNames += 1;
    }
  }

  return {
    fileNames,
    unsupportedNotices:
      pageWords.split("file type is not supported").length - 1,
    tooSmallNotices: pageWords.split("File too small").length - 1,
  };
}
