// Attaches local files to the open ChatGPT composer, one after the next.
// It uses the page's file input, which can stay hidden.

import { access } from "node:fs/promises";
import { basename } from "node:path";
import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const fileFieldSelector = 'input[type="file"]';
const attachmentTileSelector = 'form [class~="group/composer-attachment"]';
const removeButtonSelector = 'form button[aria-label^="Remove "]';
const removeLimit = 20;
const attachedFileWaitMilliseconds = 1_500;
const attachedFilePollMilliseconds = 100;

export async function attachAskFile(
  page: ChromeTab,
  filePaths: readonly string[],
): Promise<void> {
  await clearComposerFiles(page);

  for (const filePath of filePaths) {
    await attachOneAskFile(page, filePath);
  }
}

export async function clearComposerFiles(page: ChromeTab): Promise<number> {
  let removed = 0;
  let guard = 0;

  while (guard < removeLimit) {
    const remaining = await page.evaluate(countComposerAttachments);

    if (typeof remaining != "number" || remaining <= 0) {
      return removed;
    }

    await page.hover(attachmentTileSelector);

    const clicked = await page.clickFirst([removeButtonSelector]);

    if (clicked == false) {
      return removed;
    }

    removed += 1;
    guard += 1;
  }

  return removed;
}

function countComposerAttachments(): number {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  return document.querySelectorAll('form [class~="group/composer-attachment"]')
    .length;
}

async function attachOneAskFile(
  page: ChromeTab,
  filePath: string,
): Promise<void> {
  try {
    await access(filePath);
  } catch {
    throw new Error(`ChatGPT file was not found: ${filePath}`);
  }

  const fileCheck: AttachedFileCheck = {
    fileName: basename(filePath),
    tilesBefore: await countAttachmentTiles(page),
    tileSelector: attachmentTileSelector,
  };
  const attached = await page.setInputFiles(fileFieldSelector, [filePath]);

  if (attached) {
    const shown = await waitForAttachedFile(page, fileCheck);

    if (shown == "shown") {
      return;
    }
  }

  const opened = await page.clickFirst([
    'button[data-testid="composer-plus-btn"]',
    'button[aria-label="Add files and more"]',
    'button[aria-label="Add photos & files"]',
  ]);

  if (opened) {
    await page.clickText("Add photos & files");
  }

  const retried = await page.setInputFiles(fileFieldSelector, [filePath]);

  if (retried == false) {
    throw new Error("ChatGPT file input was not found.");
  }

  const shown = await waitForAttachedFile(page, fileCheck);

  if (shown != "shown") {
    throw new Error(`ChatGPT did not show the attached file. ${shown}`);
  }
}

// What proves one file reached the composer: one more attachment tile than
// before. ChatGPT shows an image as a picture and can rename it (page.png
// became page(2).webp), so its name is not on the page. The name counts only
// when the page shows no tiles at all, as when ChatGPT renames the tile class;
// otherwise an earlier message that names the same file would count.
interface AttachedFileCheck {
  fileName: string;
  tilesBefore: number;
  tileSelector: string;
}

async function countAttachmentTiles(page: ChromeTab): Promise<number> {
  const tileCount = await page.evaluate(countComposerAttachments);

  if (typeof tileCount != "number") {
    return 0;
  }

  return tileCount;
}

// The tile can paint a moment after the file is set. Retrying sooner would
// attach the same file twice.
async function waitForAttachedFile(
  page: ChromeTab,
  fileCheck: AttachedFileCheck,
): Promise<string> {
  const deadline = Date.now() + attachedFileWaitMilliseconds;
  let shown = await page.evaluate(getAttachedFile, fileCheck);

  while (shown != "shown" && Date.now() < deadline) {
    await setTimeout(attachedFilePollMilliseconds);
    shown = await page.evaluate(getAttachedFile, fileCheck);
  }

  return shown;
}

function getAttachedFile(fileCheck: AttachedFileCheck): string {
  // Playwright serializes this function into the page, so it stays self-contained.
  const tileCount = document.querySelectorAll(fileCheck.tileSelector).length;
  const hasNewTile = tileCount > fileCheck.tilesBefore;

  if (hasNewTile) {
    return "shown";
  }

  const hasNoTiles = tileCount == 0;
  const pageElement = document.body;
  let pageCopy = "";

  if (pageElement != null) {
    pageCopy = pageElement.innerText;
  }

  if (hasNoTiles && pageCopy.includes(fileCheck.fileName)) {
    return "shown";
  }

  const inputs = document.querySelectorAll('input[type="file"]');
  let report = `tiles ${tileCount} | inputs ${inputs.length}`;
  let index = 0;
  let mark = "";
  let parent: Element | null = null;

  for (const fileChooser of inputs) {
    parent = fileChooser.parentElement;
    mark = "";

    if (parent != null) {
      mark = parent.getAttribute("data-testid") ?? "";

      if (mark.length == 0) {
        mark = parent.getAttribute("class") ?? "";
      }
    }

    report += ` | ${index}:${mark.slice(0, 48)}`;
    index += 1;
  }

  return report;
}
