// Switches the composer into Frames mode and picks the start image.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  pickerOpenMilliseconds,
  pollClick,
  pollIntervalMilliseconds,
  pollPageFlag,
  pressEscape,
  uploadPollMilliseconds,
  uploadReadyMilliseconds,
} from "./controls.ts";
import { getShortUploadName } from "./media-address.ts";

const filePickerSelector = 'input[type="file"]';
const startImageSelector = 'img[src*="media.getMediaUrlRedirect"]';
const pickerCloseMilliseconds = 600;
const pickerRetryMilliseconds = 700;
const frameAssignMilliseconds = 800;
const framesWaitMilliseconds = 6_000;
const pickerAttempts = 3;
const assignRounds = 2;
const assignClicks = 5;

export async function closeFlowPicker(page: ChromeTab): Promise<void> {
  let attempt = 0;

  while (attempt < pickerAttempts) {
    const open = await page.evaluate(isFlowPickerOpen);

    if (open != true) {
      return;
    }

    await page.evaluate(pressEscape);
    await setTimeout(pickerCloseMilliseconds);

    const stillOpen = await page.evaluate(isFlowPickerOpen);

    if (stillOpen != true) {
      return;
    }

    await page.clickText("Go Back");
    await setTimeout(pickerCloseMilliseconds);
    attempt += 1;
  }
}

export async function openFramesMode(page: ChromeTab): Promise<void> {
  const framesReady = await page.evaluate(isFramesComposerShown);

  if (framesReady == true) {
    return;
  }

  const switched = await page.clickText("Agent");

  if (switched == false) {
    throw new Error(
      "Flow: could not switch the composer into Frames (image-to-video) mode; switch it manually and retry.",
    );
  }

  const ready = await pollPageFlag(
    page,
    isFramesComposerShown,
    true,
    framesWaitMilliseconds,
    pollIntervalMilliseconds,
  );

  if (ready == false) {
    throw new Error(
      "Flow: could not switch the composer into Frames (image-to-video) mode; switch it manually and retry.",
    );
  }
}

async function openStartPicker(page: ChromeTab): Promise<void> {
  const alreadyOpen = await page.evaluate(isFlowPickerOpen);

  if (alreadyOpen == true) {
    return;
  }

  let attempt = 0;
  let openedSlot = false;

  while (attempt < pickerAttempts) {
    openedSlot = await page.clickText("Start");

    if (openedSlot == false) {
      openedSlot = await page.clickFirst([startImageSelector]);
    }

    if (openedSlot == false) {
      throw new Error("Flow: Start frame slot not found in the composer.");
    }

    const opened = await pollPageFlag(
      page,
      isFlowPickerOpen,
      true,
      pickerOpenMilliseconds,
      pollIntervalMilliseconds,
    );

    if (opened) {
      return;
    }

    await setTimeout(pickerRetryMilliseconds);
    attempt += 1;
  }

  throw new Error("Flow: the Start-frame asset picker did not open.");
}

export async function attachStartImage(
  page: ChromeTab,
  startImagePath: string,
): Promise<void> {
  await openStartPicker(page);

  const uploaded = await page.setInputFiles(filePickerSelector, [
    startImagePath,
  ]);

  if (uploaded == false) {
    throw new Error("Flow: no file input in the asset picker.");
  }

  const labelPrefix = getShortUploadName(startImagePath);
  let round = 0;
  let clickCount = 0;
  let assigned = false;

  while (round < assignRounds) {
    const chosen = await pollClick(
      page,
      labelPrefix,
      uploadReadyMilliseconds,
      uploadPollMilliseconds,
    );

    if (chosen == false) {
      throw new Error(
        "Flow: the uploaded Start frame never finished processing.",
      );
    }

    await setTimeout(pickerRetryMilliseconds);

    clickCount = 0;
    assigned = false;

    while (clickCount < assignClicks) {
      await page.clickText("Add to Prompt");

      const closed = await pollPageFlag(
        page,
        isFlowPickerOpen,
        false,
        3_000,
        500,
      );

      if (closed) {
        assigned = true;
        break;
      }

      clickCount += 1;
    }

    if (assigned) {
      await setTimeout(frameAssignMilliseconds);

      return;
    }

    round += 1;
  }

  throw new Error(
    "Flow: could not assign the Start frame (picker stayed open).",
  );
}

export function isFramesComposerShown(): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const nodes = document.querySelectorAll("div,button,span");
  let ownWords = "";

  for (const node of nodes) {
    ownWords = "";

    for (const child of node.childNodes) {
      if (child.nodeType != Node.TEXT_NODE) {
        continue;
      }

      ownWords += child.textContent ?? "";
    }

    ownWords = ownWords.trim();

    if (ownWords == "End" || ownWords == "Start") {
      return true;
    }
  }

  return false;
}

function isFlowPickerOpen(): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  let pageCopy = "";

  // Only the words on screen show that the asset picker is open.
  if (document.body != null) {
    // biome-ignore lint/performance/useDomNodeTextContent: hidden nodes must not count as the picker
    pageCopy = document.body.innerText;
  }

  // Visible copy that the asset picker is open. Example: "Upload media".
  return pageCopy.toLowerCase().includes("upload media");
}

export function isStartFrameShown(): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const images = document.querySelectorAll("img");
  let imageUrl = "";
  let width = 0;
  let height = 0;
  let top = 0;

  for (const image of images) {
    const rect = image.getBoundingClientRect();

    imageUrl = image.getAttribute("src") ?? "";
    width = rect.width;
    height = rect.height;
    top = rect.top;

    if (imageUrl.includes("media.getMediaUrlRedirect") == false) {
      continue;
    }

    if (width < 20 || width > 96) {
      continue;
    }

    if (height > 96) {
      continue;
    }

    if (top <= window.innerHeight * 0.4) {
      continue;
    }

    return true;
  }

  return false;
}
