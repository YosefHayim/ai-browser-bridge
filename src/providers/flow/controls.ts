// Clicks and waits for Flow controls: labelled buttons, menus, dialogs and the rename field.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const clipMenuSelector = '[data-bridge-kebab="1"]';
const projectMenuSelector = '[data-bridge-more="1"]';
const renameFieldSelector = 'input[aria-label="Editable text"]';
const menuSettleMilliseconds = 400;
const renameSettleMilliseconds = 1_000;
const confirmWindowMilliseconds = 5_000;
const clipLeaveMilliseconds = 8_000;
export const pickerOpenMilliseconds = 4_000;
export const uploadReadyMilliseconds = 90_000;
export const pollIntervalMilliseconds = 400;
export const uploadPollMilliseconds = 1_200;

interface FlowMenuMark {
  clipId: string;
  label: string;
}

function getClipTileSelector(clipId: string): string {
  return `video[src*="${clipId}"]`;
}

export async function clickFlowControl(
  page: ChromeTab,
  label: string,
): Promise<void> {
  const clicked = await page.clickText(label);

  if (clicked == false) {
    throw new Error(`Flow control not found: ${label}`);
  }
}

export async function pollClick(
  page: ChromeTab,
  label: string,
  timeoutMilliseconds: number,
  intervalMilliseconds: number,
): Promise<boolean> {
  const startedAt = Date.now();

  while (Date.now() - startedAt <= timeoutMilliseconds) {
    const clicked = await page.clickText(label);

    if (clicked) {
      return true;
    }

    const timedOut = Date.now() - startedAt > timeoutMilliseconds;

    if (timedOut) {
      return false;
    }

    await setTimeout(intervalMilliseconds);
  }

  return false;
}

export async function pollClickFirst(
  page: ChromeTab,
  selectors: readonly string[],
  timeoutMilliseconds: number,
  intervalMilliseconds: number,
): Promise<boolean> {
  const startedAt = Date.now();

  while (Date.now() - startedAt <= timeoutMilliseconds) {
    const clicked = await page.clickFirst(selectors);

    if (clicked) {
      return true;
    }

    const timedOut = Date.now() - startedAt > timeoutMilliseconds;

    if (timedOut) {
      return false;
    }

    await setTimeout(intervalMilliseconds);
  }

  return false;
}

export async function pollPageFlag(
  page: ChromeTab,
  readFlag: () => boolean,
  wanted: boolean,
  timeoutMilliseconds: number,
  intervalMilliseconds: number,
): Promise<boolean> {
  const startedAt = Date.now();

  while (Date.now() - startedAt <= timeoutMilliseconds) {
    const flag = await page.evaluate(readFlag);

    if (flag == wanted) {
      return true;
    }

    const timedOut = Date.now() - startedAt > timeoutMilliseconds;

    if (timedOut) {
      return false;
    }

    await setTimeout(intervalMilliseconds);
  }

  return false;
}

export async function openClipMenu(
  page: ChromeTab,
  clipId: string,
): Promise<void> {
  const hovered = await page.hover(getClipTileSelector(clipId));

  if (hovered == false) {
    throw new Error(`Flow clip not found: ${clipId}`);
  }

  await setTimeout(menuSettleMilliseconds);

  const tagged = await page.evaluate(tagFlowControl, {
    clipId,
    label: "more",
  });

  if (tagged != true) {
    throw new Error("Flow control not found: more");
  }

  const opened = await page.clickFirst([clipMenuSelector]);

  if (opened == false) {
    throw new Error("Flow control not found: more");
  }
}

export async function openProjectMenu(page: ChromeTab): Promise<void> {
  const tagged = await page.evaluate(tagFlowControl, {
    clipId: "",
    label: "more options",
  });

  if (tagged != true) {
    throw new Error("Flow control not found: more options");
  }

  // The mark can disappear when the page redraws before the click.
  let opened = await page.clickFirst([projectMenuSelector]);

  if (opened == false) {
    opened = await page.clickText("More options for the project");
  }

  if (opened == false) {
    opened = await page.clickText("More options");
  }

  if (opened == false) {
    throw new Error("Flow control not found: more options");
  }
}

// Returns false when no confirm window came. Flow may not always ask, so the
// caller then looks whether the clip or the project is gone.
export async function confirmFlowDialog(page: ChromeTab): Promise<boolean> {
  const deadline = Date.now() + confirmWindowMilliseconds;

  while (Date.now() < deadline) {
    const confirmLabel = await page.evaluate(getFlowConfirmLabel);

    if (confirmLabel.length > 0) {
      await clickFlowControl(page, confirmLabel);

      return true;
    }

    await setTimeout(pollIntervalMilliseconds);
  }

  return false;
}

export async function waitForClipToLeave(
  page: ChromeTab,
  clipId: string,
): Promise<boolean> {
  const deadline = Date.now() + clipLeaveMilliseconds;

  while (Date.now() < deadline) {
    // The library shows a clip as a picture or as a video.
    const shownCount = await page.count(`[src*="${clipId}"]`);

    if (shownCount == 0) {
      return true;
    }

    await setTimeout(pollIntervalMilliseconds);
  }

  return false;
}

export async function submitFlowRename(
  page: ChromeTab,
  nextName: string,
): Promise<void> {
  await page.evaluate(pressEscape);
  await setTimeout(menuSettleMilliseconds);

  const filled = await page.fill([renameFieldSelector], nextName);

  if (filled == false) {
    throw new Error("Flow rename field is missing.");
  }

  await page.pressEnter();
  await setTimeout(renameSettleMilliseconds);
}

function tagFlowControl(menuMark: FlowMenuMark): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const wanted = menuMark.label.toLowerCase();
  const hasClipId = menuMark.clipId.length > 0;
  let root: ParentNode = document;
  let tile: Element | null = null;
  let videoUrl = "";
  let climbed = 0;
  let buttonLabel = "";

  if (hasClipId) {
    const videos = document.querySelectorAll("video");

    for (const video of videos) {
      videoUrl = video.getAttribute("src") ?? "";

      if (videoUrl.includes(menuMark.clipId) == false) {
        continue;
      }

      tile = video;
      break;
    }

    if (tile == null) {
      return false;
    }

    climbed = 0;

    while (climbed < 6 && tile.parentElement != null) {
      tile = tile.parentElement;
      climbed += 1;
    }

    root = tile;
  }

  const oldMarks = document.querySelectorAll(
    "[data-bridge-kebab],[data-bridge-more]",
  );

  for (const oldMark of oldMarks) {
    oldMark.removeAttribute("data-bridge-kebab");
    oldMark.removeAttribute("data-bridge-more");
  }

  const buttons = root.querySelectorAll('button, [role="button"]');

  for (const button of buttons) {
    buttonLabel = button.getAttribute("aria-label") ?? "";

    if (buttonLabel.length == 0) {
      buttonLabel = button.textContent ?? "";
    }

    if (buttonLabel.toLowerCase().includes(wanted) == false) {
      continue;
    }

    if (hasClipId) {
      button.setAttribute("data-bridge-kebab", "1");
    } else {
      button.setAttribute("data-bridge-more", "1");
    }

    return true;
  }

  return false;
}

function getFlowConfirmLabel(): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const dialog = document.querySelector(
    '[role="alertdialog"], [role="dialog"]',
  );

  if (dialog == null) {
    return "";
  }

  const confirmNames = [
    "Move to trash",
    "Delete project",
    "Delete",
    "Remove",
    "Confirm",
    "Done",
  ];
  const buttons = dialog.querySelectorAll("button");
  let buttonLabel = "";

  for (const button of buttons) {
    buttonLabel = (button.textContent ?? "").trim();

    for (const confirmName of confirmNames) {
      if (buttonLabel.endsWith(confirmName) == false) {
        continue;
      }

      return confirmName;
    }
  }

  return "";
}

export function pressEscape(): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );

  return true;
}
