// Makes one video in the newer prompt box, starting from an uploaded image.

import { basename } from "node:path";
import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { type FlowClip, listClipMediaUrls } from "./clips.ts";
import {
  pickerOpenMilliseconds,
  pollClick,
  pollClickFirst,
  pollIntervalMilliseconds,
  pollPageFlag,
  uploadPollMilliseconds,
  uploadReadyMilliseconds,
} from "./controls.ts";
import { parseClipId } from "./media-address.ts";
import { waitForFreshClip } from "./wait-for-clip.ts";

export function isFlowPromptShown(): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  return (
    document.querySelector("flow-base-prompt-box [role='textbox']") != null
  );
}

function isFlowSingleVideoChosen(): boolean {
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const settingsChip = document.querySelector(
    'button[aria-label="Settings trigger"]',
  );
  const chipCopy = (settingsChip?.textContent ?? "").trim();
  const isVideo = chipCopy.startsWith("Video");
  const isSingle = chipCopy.endsWith("x1");

  return isVideo && isSingle;
}

function isFlowAddMenuOpen(): boolean {
  // Keep every helper inline so no nested named function is rewritten during bundling.
  return document.querySelector("flow-add-menu-popover-content") != null;
}

function isFlowUploadReady(fileName: string): boolean {
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const addMenu = document.querySelector("flow-add-menu-popover-content");
  const isAddMenuMissing = addMenu == null;

  if (isAddMenuMissing) {
    return false;
  }

  const addMenuWords = addMenu.textContent ?? "";
  const isFileListed = addMenuWords.includes(fileName);
  const isUploading = addMenuWords.includes("Uploading");

  return isFileListed && isUploading == false;
}

async function chooseSingleVideo(page: ChromeTab): Promise<void> {
  // A new project starts in Image mode with two results. The settings popover
  // switches it to a video built from ingredients, one clip per run.
  const settingsOpened = await page.clickFirst([
    'button[aria-label="Settings trigger"]',
  ]);

  if (settingsOpened == false) {
    throw new Error("Flow: could not open the generation settings.");
  }

  const videoChosen = await pollClickFirst(
    page,
    ['.cdk-overlay-container button[role="radio"]:has-text("Video")'],
    pickerOpenMilliseconds,
    pollIntervalMilliseconds,
  );

  if (videoChosen == false) {
    throw new Error("Flow: could not choose Video mode.");
  }

  // Flow keeps the last mode per account; the start image goes in as an ingredient.
  const ingredientsChosen = await pollClickFirst(
    page,
    ['.cdk-overlay-container button[role="radio"]:has-text("Ingredients")'],
    pickerOpenMilliseconds,
    pollIntervalMilliseconds,
  );

  if (ingredientsChosen == false) {
    throw new Error("Flow: could not choose Ingredients mode.");
  }

  const singleChosen = await pollClickFirst(
    page,
    ['.cdk-overlay-container button[role="radio"]:has-text("x1")'],
    pickerOpenMilliseconds,
    pollIntervalMilliseconds,
  );

  if (singleChosen == false) {
    throw new Error("Flow: could not choose one clip per run.");
  }

  await page.pressEscape();

  const isChosen = await pollPageFlag(
    page,
    isFlowSingleVideoChosen,
    true,
    pickerOpenMilliseconds,
    pollIntervalMilliseconds,
  );

  if (isChosen == false) {
    throw new Error("Flow: the settings did not switch to one video clip.");
  }
}

async function addPromptImage(
  page: ChromeTab,
  imagePath: string,
): Promise<void> {
  // The ingredients menu has no file input. Its Upload media button opens the
  // native file chooser, then Flow asks the user to confirm the image rights.
  const rightsDialogMilliseconds = 5_000;

  const menuOpened = await page.clickFirst([
    'button[aria-label="Add ingredients to the prompt box"]',
  ]);

  if (menuOpened == false) {
    throw new Error("Flow: could not open the ingredients menu.");
  }

  const opened = await pollPageFlag(
    page,
    isFlowAddMenuOpen,
    true,
    pickerOpenMilliseconds,
    pollIntervalMilliseconds,
  );

  if (opened == false) {
    throw new Error("Flow: the ingredients menu did not open.");
  }

  const uploaded = await page.chooseFiles?.(
    ['flow-add-menu-popover-content button:has-text("Upload media")'],
    [imagePath],
  );

  if (uploaded != true) {
    throw new Error("Flow: could not upload the start image.");
  }

  // The rights dialog shows only for some uploads, so a missing dialog is fine.
  await pollClickFirst(
    page,
    ['mat-dialog-actions button:has-text("I agree")'],
    rightsDialogMilliseconds,
    pollIntervalMilliseconds,
  );

  const fileName = basename(imagePath);
  const uploadDeadline = Date.now() + uploadReadyMilliseconds;
  let isUploadReady = false;

  while (isUploadReady == false && Date.now() < uploadDeadline) {
    await setTimeout(uploadPollMilliseconds);
    isUploadReady = await page.evaluate(isFlowUploadReady, fileName);
  }

  if (isUploadReady == false) {
    throw new Error(
      "Flow: the uploaded start image never finished processing.",
    );
  }

  const added = await page.clickFirst([
    'flow-add-menu-popover-content button:has-text("Add to prompt")',
  ]);

  if (added == false) {
    throw new Error("Flow: could not add the start image to the prompt.");
  }

  const closed = await pollPageFlag(
    page,
    isFlowAddMenuOpen,
    false,
    pickerOpenMilliseconds,
    pollIntervalMilliseconds,
  );

  if (closed == false) {
    throw new Error(
      "Flow: the ingredients menu stayed open after adding the image.",
    );
  }
}

export async function generateFromPromptBox(
  page: ChromeTab,
  prompt: string,
  startImagePath: string,
): Promise<FlowClip> {
  const address = page.url();
  const isExistingProject = address.includes("/project/");

  // An open project belongs to the account. Generation starts from a new one.
  if (isExistingProject) {
    await page.goto("https://flow.google.com/");
  }

  const shown = await page.evaluate(isFlowPromptShown);

  if (shown == false) {
    // Flow home renders the New project button after the page has loaded.
    const opened = await pollClick(page, "New project", 8_000, 250);

    if (opened == false) {
      throw new Error("Flow: could not open a project composer.");
    }

    const ready = await pollPageFlag(page, isFlowPromptShown, true, 8_000, 250);

    if (ready == false) {
      throw new Error("Flow: could not open a project composer.");
    }
  }

  await chooseSingleVideo(page);

  const filled = await page.fill(
    ["flow-base-prompt-box [role='textbox']"],
    prompt,
  );

  if (filled == false) {
    throw new Error("Flow: prompt input not found.");
  }

  await addPromptImage(page, startImagePath);

  // The uploaded start image joins the project grid, so it counts as known.
  const knownUrls = await page.evaluate(listClipMediaUrls);
  const knownIds: string[] = [];

  if (knownUrls != null) {
    for (const knownUrl of knownUrls) {
      const knownId = parseClipId(knownUrl);

      if (knownId.length == 0) {
        continue;
      }

      knownIds.push(knownId);
    }
  }

  const started = await page.clickFirst([
    'button[aria-label="Start generation"]',
  ]);

  if (started == false) {
    throw new Error("Flow: could not find the Create button.");
  }

  return await waitForFreshClip(page, knownIds);
}
