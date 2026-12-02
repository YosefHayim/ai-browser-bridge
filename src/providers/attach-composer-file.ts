// Attaches one local file to the open composer.
// The page's file input can stay hidden.

import { access } from "node:fs/promises";
import { basename } from "node:path";
import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const fileInput = 'input[type="file"]';

export async function attachComposerFile(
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
  const attached = await page.setInputFiles(fileInput, [filePath]);

  if (attached == false) {
    throw new Error(`${label} file input was not found.`);
  }

  const deadline = Date.now() + 2_000;

  while (Date.now() < deadline) {
    const shown = await page.evaluate(readAttachedName, fileName);

    if (shown == "shown") return;

    if (shown == "too-small") {
      throw new Error(`${label} rejected the file because it is too small.`);
    }

    await setTimeout(200);
  }

  throw new Error(`${label} did not show the attached file.`);
}

function readAttachedName(fileName: string): string {
  const pageRoot = document.body;

  if (pageRoot != null && (pageRoot.textContent ?? "").includes(fileName)) {
    return "shown";
  }

  const images = document.querySelectorAll("img");

  for (const image of images) {
    const alt = image.getAttribute("alt") ?? "";

    if (alt.includes(fileName)) return "shown";
  }

  const nodes = document.querySelectorAll("[title], [aria-label]");

  for (const node of nodes) {
    const title = node.getAttribute("title") ?? "";
    const label = node.getAttribute("aria-label") ?? "";

    if (title.includes(fileName)) return "shown";
    if (label.includes(fileName)) return "shown";
  }

  if (
    pageRoot != null &&
    (pageRoot.textContent ?? "").includes("File too small")
  ) {
    return "too-small";
  }

  return "missing";
}
