// Attaches local files to the open composer, one after the next.
// The page's file input can stay hidden. Each name must show before the next file.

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
  const attached = await page.setInputFiles(fileFieldSelector, [filePath]);

  if (attached == false) {
    throw new Error(`${label} file input was not found.`);
  }

  const deadline = Date.now() + 2_000;
  let isFileShown = false;

  while (Date.now() < deadline) {
    const attachedStatus = await page.evaluate(getAttachedFileStatus, fileName);

    if (attachedStatus == "shown") {
      isFileShown = true;
      break;
    }

    if (attachedStatus == "too-small") {
      throw new Error(`${label} rejected the file because it is too small.`);
    }

    if (attachedStatus == "unsupported") {
      throw new Error(
        `${label} rejected this file type. Attach a PNG, JPG, WebP, GIF, or PDF.`,
      );
    }

    await setTimeout(200);
  }

  if (isFileShown) {
    return;
  }

  throw new Error(`${label} did not show the attached file.`);
}

function getAttachedFileStatus(fileName: string): string {
  const pageWords = document.body?.textContent ?? "";

  if (pageWords.includes("file type is not supported")) {
    return "unsupported";
  }

  if (pageWords.includes(fileName)) {
    return "shown";
  }

  const images = document.querySelectorAll("img");

  for (const image of images) {
    const alt = image.getAttribute("alt") ?? "";

    if (alt.includes(fileName)) {
      return "shown";
    }
  }

  const labelNodes = document.querySelectorAll("[title], [aria-label]");

  for (const labelNode of labelNodes) {
    const title = labelNode.getAttribute("title") ?? "";
    const label = labelNode.getAttribute("aria-label") ?? "";

    if (title.includes(fileName)) {
      return "shown";
    }

    if (label.includes(fileName)) {
      return "shown";
    }
  }

  if (pageWords.includes("File too small")) {
    return "too-small";
  }

  return "missing";
}
