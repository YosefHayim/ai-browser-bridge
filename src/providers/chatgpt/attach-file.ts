// Attaches one local file to the open ChatGPT composer.
// It uses the page's file input, which can stay hidden.

import { access } from "node:fs/promises";
import { basename } from "node:path";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const fileInput = 'input[type="file"]';

export async function attachAskFile(
  page: ChromeTab,
  filePath: string,
): Promise<void> {
  try {
    await access(filePath);
  } catch {
    throw new Error(`ChatGPT file was not found: ${filePath}`);
  }

  const fileName = basename(filePath);
  const attached = await page.setInputFiles(fileInput, [filePath]);

  if (attached) {
    const shown = await page.evaluate(readAttachedFile, fileName);

    if (shown == "shown") return;
  }

  const opened = await page.clickFirst([
    'button[data-testid="composer-plus-btn"]',
    'button[aria-label="Add files and more"]',
    'button[aria-label="Add photos & files"]',
  ]);

  if (opened) await page.clickText("Add photos & files");

  const retried = await page.setInputFiles(fileInput, [filePath]);

  if (retried == false) throw new Error("ChatGPT file input was not found.");

  const shown = await page.evaluate(readAttachedFile, fileName);

  if (shown != "shown") {
    throw new Error(`ChatGPT did not show the attached file. ${shown}`);
  }
}

function readAttachedFile(fileName: string): string {
  const bodyElement = document.body;
  var body = "";

  if (bodyElement != null) body = bodyElement.innerText;
  if (body.includes(fileName)) return "shown";

  const inputs = document.querySelectorAll('input[type="file"]');
  var report = `inputs ${inputs.length}`;
  var index = 0;
  var mark = "";
  var parent: Element | null = null;

  for (const input of inputs) {
    parent = input.parentElement;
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
