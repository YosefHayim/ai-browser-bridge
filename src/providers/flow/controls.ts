// Clicks and waits for Flow controls: labelled buttons, menus, dialogs and the rename field.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { parseClipId, parseProjectId } from "./media-address.ts";

const confirmSelector = '[data-bridge-confirm="1"]';
const projectMenuAttempts = 20;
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
  clipUrl: string;
  label: string;
}

interface DeletedClip {
  clipId: string;
  otherClipIds: string[];
  projectId: string;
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
  const videoUrls = await page.evaluate(listMediaUrls, "video");
  const clipUrl = videoUrls.find(function hasExactClipId(videoUrl) {
    return parseClipId(videoUrl) == clipId;
  });

  if (clipUrl == null) {
    throw new Error(`Flow clip not found: ${clipId}`);
  }

  const hovered = await page.hover(`video[src="${clipUrl}"]`);

  if (hovered == false) {
    throw new Error(`Flow clip not found: ${clipId}`);
  }

  await setTimeout(menuSettleMilliseconds);

  const tagged = await page.evaluate(tagFlowControl, {
    clipUrl,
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
  let attempt = 0;

  // The page can still be loading, and a redraw can remove the mark.
  while (attempt < projectMenuAttempts) {
    // A clip has a "More options" button too, so only the full label counts.
    const tagged = await page.evaluate(tagFlowControl, {
      clipUrl: "",
      label: "more options for the project",
    });

    if (tagged == true) {
      const opened = await page.clickFirst([projectMenuSelector]);

      if (opened) {
        return;
      }
    }

    await setTimeout(pollIntervalMilliseconds);
    attempt += 1;
  }

  throw new Error("Flow control not found: more options for the project");
}

// Clicks a delete control and confirms it, only in a window that opened after
// the click. Flow may not always ask, so the caller checks what is gone.
export async function clickFlowDelete(
  page: ChromeTab,
  label: string,
): Promise<void> {
  await page.evaluate(markEarlierDialogs);
  await clickFlowControl(page, label);

  const deadline = Date.now() + confirmWindowMilliseconds;

  while (Date.now() < deadline) {
    const tagged = await page.evaluate(tagFlowConfirm);

    if (tagged) {
      const confirmed = await page.clickFirst([confirmSelector]);

      if (confirmed) {
        return;
      }
    }

    await setTimeout(pollIntervalMilliseconds);
  }
}

// The library shows a clip as a picture or as a video.
export async function listShownClipIds(page: ChromeTab): Promise<string[]> {
  const mediaUrls = await page.evaluate(listMediaUrls, "img, video, source");
  const mediaIds = mediaUrls.map(parseClipId);

  return mediaIds.filter(function isClipId(mediaId) {
    return mediaId.length > 0;
  });
}

// A page that redraws shows no clips for a moment, so the other clips have to
// be there before the missing one counts as deleted.
export async function waitForClipToLeave(
  page: ChromeTab,
  deletedClip: DeletedClip,
): Promise<boolean> {
  const deadline = Date.now() + clipLeaveMilliseconds;

  while (Date.now() < deadline) {
    const shownClipIds = await listShownClipIds(page);
    const hasOtherClips = deletedClip.otherClipIds.every(
      function isStillShown(otherClipId) {
        return shownClipIds.includes(otherClipId);
      },
    );
    const isSameProject = parseProjectId(page.url()) == deletedClip.projectId;
    const isClipShown = shownClipIds.includes(deletedClip.clipId);

    if (isClipShown == false && hasOtherClips && isSameProject) {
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
  const isClipMenu = menuMark.clipUrl.length > 0;
  let root: ParentNode = document;
  let tile: Element | null = null;
  let videoUrl = "";
  let climbed = 0;
  let buttonLabel = "";

  if (isClipMenu) {
    const videos = document.querySelectorAll("video");

    for (const video of videos) {
      videoUrl = video.getAttribute("src") ?? "";

      if (videoUrl != menuMark.clipUrl) {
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

    if (isClipMenu) {
      button.setAttribute("data-bridge-kebab", "1");
    } else {
      button.setAttribute("data-bridge-more", "1");
    }

    return true;
  }

  return false;
}

function listMediaUrls(selector: string): string[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const mediaUrls: string[] = [];

  for (const media of document.querySelectorAll(selector)) {
    mediaUrls.push(media.getAttribute("src") ?? "");
  }

  return mediaUrls;
}

function markEarlierDialogs(): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const dialogs = document.querySelectorAll(
    '[role="alertdialog"], [role="dialog"]',
  );

  for (const dialog of dialogs) {
    dialog.removeAttribute("data-bridge-earlier-dialog");

    // A closed window can stay in the page, and Flow can open it later.
    if (dialog.checkVisibility()) {
      dialog.setAttribute("data-bridge-earlier-dialog", "1");
    }
  }

  return true;
}

function tagFlowConfirm(): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const dialogs = document.querySelectorAll(
    '[role="alertdialog"], [role="dialog"]',
  );
  const confirmNames = [
    "Move to trash",
    "Delete project",
    "Delete",
    "Remove",
    "Confirm",
  ];

  for (const oldMark of document.querySelectorAll("[data-bridge-confirm]")) {
    oldMark.removeAttribute("data-bridge-confirm");
  }

  for (const dialog of dialogs) {
    const isEarlier = dialog.hasAttribute("data-bridge-earlier-dialog");

    if (isEarlier || dialog.checkVisibility() == false) {
      continue;
    }

    for (const button of dialog.querySelectorAll("button")) {
      const buttonLabel = (button.textContent ?? "").trim();

      for (const confirmName of confirmNames) {
        if (buttonLabel.endsWith(confirmName)) {
          button.setAttribute("data-bridge-confirm", "1");

          return true;
        }
      }
    }
  }

  return false;
}

export function pressEscape(): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );

  return true;
}
