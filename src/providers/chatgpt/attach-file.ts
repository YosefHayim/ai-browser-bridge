// Attaches local files to the open ChatGPT composer, one after the next.
// It uses the page's file input, which can stay hidden.

import { access } from "node:fs/promises";
import { basename } from "node:path";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const fileFieldSelector = 'input[type="file"]';
const attachmentTileSelector = 'form [class~="group/composer-attachment"]';
const removeButtonSelector = 'form button[aria-label^="Remove "]';
const removeLimit = 20;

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
  var removed = 0;
  var guard = 0;

  while (guard < removeLimit) {
    const remaining = await page.evaluate(countComposerAttachments);

    if (typeof remaining != "number" || remaining <= 0) return removed;

    await page.hover(attachmentTileSelector);

    const clicked = await page.clickFirst([removeButtonSelector]);

    if (clicked == false) return removed;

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

  const fileName = basename(filePath);
  const attached = await page.setInputFiles(fileFieldSelector, [filePath]);

  if (attached) {
    const shown = await page.evaluate(getAttachedFile, fileName);

    if (shown == "shown") return;
  }

  const opened = await page.clickFirst([
    'button[data-testid="composer-plus-btn"]',
    'button[aria-label="Add files and more"]',
    'button[aria-label="Add photos & files"]',
  ]);

  if (opened) await page.clickText("Add photos & files");

  const retried = await page.setInputFiles(fileFieldSelector, [filePath]);

  if (retried == false) throw new Error("ChatGPT file input was not found.");

  const shown = await page.evaluate(getAttachedFile, fileName);

  if (shown != "shown") {
    throw new Error(`ChatGPT did not show the attached file. ${shown}`);
  }
}

function getAttachedFile(fileName: string): string {
  const pageElement = document.body;
  var pageCopy = "";

  if (pageElement != null) pageCopy = pageElement.innerText;
  if (pageCopy.includes(fileName)) return "shown";

  const inputs = document.querySelectorAll('input[type="file"]');
  var report = `inputs ${inputs.length}`;
  var index = 0;
  var mark = "";
  var parent: Element | null = null;

  for (const fileChooser of inputs) {
    parent = fileChooser.parentElement;
    mark = "";

    if (parent != null) {
      mark = parent.getAttribute("data-testid") ?? "";

      if (mark.length == 0) mark = parent.getAttribute("class") ?? "";
    }

    report += ` | ${index}:${mark.slice(0, 48)}`;
    index += 1;
  }

  return report;
}
