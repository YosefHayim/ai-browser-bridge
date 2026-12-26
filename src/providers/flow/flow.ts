// Drives Google Flow, the video studio at labs.google.
// It reads the open project and clicks the same studio controls Flow shows.

import { mkdir, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { findPathInsideFolder } from "@/common/folder-path.ts";
import { collapsePageWords } from "@/providers/shared-page/page-text.ts";

const clipMenuSelector = '[data-bridge-kebab="1"]';
const projectMenuSelector = '[data-bridge-more="1"]';
const ingredientRemoveSelector = '[data-bridge-ingredient-remove="1"]';
const createButtonSelector = 'button:has-text("Create"):not([aria-haspopup])';
const promptSelectors = [
  '[data-slate-editor="true"]',
  '[role="textbox"][contenteditable="true"]',
];
const renameFieldSelector = 'input[aria-label="Editable text"]';
const filePickerSelector = 'input[type="file"]';
const startImageSelector = 'img[src*="media.getMediaUrlRedirect"]';
const menuSettleMilliseconds = 400;
const renameSettleMilliseconds = 1_000;
const pickerCloseMilliseconds = 600;
const pickerRetryMilliseconds = 700;
const frameAssignMilliseconds = 800;
const ingredientSettleMilliseconds = 300;
const generationPollMilliseconds = 5_000;
const generationTimeoutMilliseconds = 600_000;
const clipSettleMilliseconds = 10_000;
const clipHoldMilliseconds = 3_000;
const failureConfirmMilliseconds = 25_000;
const framesWaitMilliseconds = 6_000;
const pickerOpenMilliseconds = 4_000;
const uploadReadyMilliseconds = 90_000;
const pollIntervalMilliseconds = 400;
const uploadPollMilliseconds = 1_200;
const labelPrefixLength = 12;
const clearIngredientLimit = 20;
const attachAttempts = 2;
const pickerAttempts = 3;
const assignRounds = 2;
const assignClicks = 5;

export interface FlowClip {
  id: string;
  url: string;
  index: number;
}

export interface FlowProject {
  id: string;
  title: string;
  url: string;
}

export interface FlowIngredient {
  id: string;
  url: string;
  index: number;
}

interface FlowProjectLink {
  href: string;
  title: string;
}

interface FlowMenuMark {
  clipId: string;
  label: string;
}

interface FlowGeneration {
  generating: boolean;
  failed: boolean;
  percent: string;
}

interface FlowClipFile {
  status: number;
  fileBase64: string;
}

function pickFlowName(address: string): string {
  const studioAddress = new URL(address);
  const pathNames = studioAddress.pathname.split("/");
  let flowName = "";

  for (const pathName of pathNames) {
    if (pathName.length == 0) {
      continue;
    }

    flowName = pathName;
  }

  if (flowName.length == 0) {
    const hostName = studioAddress.hostname.split(".")[0];

    if (hostName != null && hostName.length > 0) {
      flowName = hostName;
    }
  }

  if (flowName.length == 0) {
    throw new Error(`No Flow studio matches ${address}.`);
  }

  return flowName;
}

function pickFlowLabel(flowName: string): string {
  const firstLetter = flowName.slice(0, 1).toUpperCase();
  const remainingLetters = flowName.slice(1).toLowerCase();

  return `${firstLetter}${remainingLetters}`;
}

function pickClipId(mediaUrl: string): string {
  const parsedMediaUrl = new URL(mediaUrl, "https://flow.google.com/");
  // A redirect url names the media. Example: "?name=abc-123" -> "abc-123".
  const clipName = parsedMediaUrl.searchParams.get("name");
  const hasClipName = clipName != null && clipName.length > 0;

  if (hasClipName) {
    return clipName;
  }

  // Library stills use this path. Example: "/asb/abc" -> "abc".
  const pathParts = parsedMediaUrl.pathname.split("/");
  const libraryIndex = pathParts.indexOf("asb");

  if (libraryIndex < 0) {
    return "";
  }

  const libraryId = pathParts[libraryIndex + 1];

  if (libraryId == null) {
    return "";
  }

  return decodeURIComponent(libraryId);
}

function clipAddress(mediaUrl: string, clipId: string): string {
  if (mediaUrl.includes("/asb/")) {
    return new URL(mediaUrl, "https://flow.google.com/").href;
  }

  return createClipUrl(clipId);
}

function createClipUrl(clipId: string): string {
  const encodedId = encodeURIComponent(clipId);

  return `https://labs.google/fx/api/trpc/media.getMediaUrlRedirect?name=${encodedId}`;
}

// Reads the project id from a Flow project link.
// Example: "/project/abc/edit/def" -> "abc".
function pickProjectId(href: string): string {
  const projectPath = new URL(href, "https://labs.google/").pathname;
  const pathParts = projectPath.split("/");
  const projectIndex = pathParts.indexOf("project");

  if (projectIndex < 0) {
    return "";
  }

  const projectId = pathParts[projectIndex + 1];

  if (projectId == null) {
    return "";
  }

  return projectId;
}

function pickUploadStem(imagePath: string): string {
  const fileName = basename(imagePath);
  const dot = fileName.lastIndexOf(".");
  let stem = fileName;

  if (dot > 0) {
    stem = fileName.slice(0, dot);
  }

  return stem.slice(0, labelPrefixLength);
}

function getClipTileSelector(clipId: string): string {
  return `video[src*="${clipId}"]`;
}

async function clickFlowControl(page: ChromeTab, label: string): Promise<void> {
  const clicked = await page.clickText(label);

  if (clicked == false) {
    throw new Error(`Flow control not found: ${label}`);
  }
}

async function pollClick(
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

async function pollClickFirst(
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

async function pollPageFlag(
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

async function openClipMenu(
  page: ChromeTab,
  clipId: string,
  tagFlowControl: (menuMark: FlowMenuMark) => boolean,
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

async function openProjectMenu(
  page: ChromeTab,
  tagFlowControl: (menuMark: FlowMenuMark) => boolean,
): Promise<void> {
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

async function confirmFlowDialog(
  page: ChromeTab,
  getFlowConfirmLabel: () => string,
): Promise<void> {
  const confirmLabel = await page.evaluate(getFlowConfirmLabel);

  if (confirmLabel.length == 0) {
    return;
  }

  await clickFlowControl(page, confirmLabel);
}

async function submitFlowRename(
  page: ChromeTab,
  nextName: string,
  pressEscape: () => boolean,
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

async function closeFlowPicker(
  page: ChromeTab,
  isFlowPickerOpen: () => boolean,
  pressEscape: () => boolean,
): Promise<void> {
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

async function openFramesMode(
  page: ChromeTab,
  isFramesComposerShown: () => boolean,
): Promise<void> {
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

async function openStartPicker(
  page: ChromeTab,
  isFlowPickerOpen: () => boolean,
): Promise<void> {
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

async function attachStartImage(
  page: ChromeTab,
  startImagePath: string,
  isFlowPickerOpen: () => boolean,
): Promise<void> {
  await openStartPicker(page, isFlowPickerOpen);

  const uploaded = await page.setInputFiles(filePickerSelector, [
    startImagePath,
  ]);

  if (uploaded == false) {
    throw new Error("Flow: no file input in the asset picker.");
  }

  const labelPrefix = pickUploadStem(startImagePath);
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

async function closeFlowModelPopover(page: ChromeTab): Promise<void> {
  // The family menu and the settings popover stay open and block other clicks.
  // Only a real Escape key closes them, one layer per press, after the last layer
  // finishes closing.
  const popoverLayerCount = 2;
  const layerCloseMilliseconds = 400;

  for (let pressCount = 0; pressCount <= popoverLayerCount; pressCount += 1) {
    const menuCount = await page.count('[role="menu"]');
    const familyButtonCount = await page.count(
      'button[aria-label="Select model family"]',
    );
    const isPopoverShown = menuCount > 0 || familyButtonCount > 0;

    if (isPopoverShown == false) {
      return;
    }

    await page.pressEscape();
    await setTimeout(layerCloseMilliseconds);
  }
}

async function openFlowModelFamilyMenu(
  page: ChromeTab,
  isLiveFlow: boolean,
): Promise<boolean> {
  // The settings popover draws its family button a moment after the trigger click.
  const popoverWaitMilliseconds = 3_000;
  const deadline = Date.now() + popoverWaitMilliseconds;

  while (true) {
    const opened = await page.clickFirst([
      'button[aria-label="Select model family"]',
    ]);

    if (opened) {
      return true;
    }

    if (isLiveFlow == false) {
      return false;
    }

    if (Date.now() >= deadline) {
      return false;
    }

    await setTimeout(250);
  }
}

async function listShownModelChoices(
  page: ChromeTab,
  listFlowModelLabels: () => string[],
  isLiveFlow: boolean,
): Promise<string[]> {
  // The family menu opens a moment after the click.
  const menuWaitMilliseconds = 3_000;
  const deadline = Date.now() + menuWaitMilliseconds;

  while (true) {
    const labels = await page.evaluate(listFlowModelLabels);
    const choices = pickFlowModelLabels(labels);
    const hasChoices = choices.length > 0;

    if (hasChoices) {
      return choices;
    }

    if (isLiveFlow == false) {
      return choices;
    }

    if (Date.now() >= deadline) {
      return choices;
    }

    await setTimeout(250);
  }
}

function pickFlowModelLabels(labels: unknown): string[] {
  if (Array.isArray(labels) == false) {
    return [];
  }

  const choices: string[] = [];

  for (const label of labels) {
    if (typeof label != "string") {
      continue;
    }

    if (isFlowModelLabel(label) == false) {
      continue;
    }

    choices.push(label);
  }

  return choices;
}

function isFlowModelLabel(label: string): boolean {
  const folded = label.toLowerCase();

  if (folded.includes("veo")) {
    return true;
  }

  if (folded.includes("imagen")) {
    return true;
  }

  if (folded.includes("nano banana")) {
    return true;
  }

  if (folded.includes("nanobanana")) {
    return true;
  }

  if (folded.includes("fast")) {
    return true;
  }

  if (folded.includes("quality")) {
    return true;
  }

  if (folded.includes("standard")) {
    return true;
  }

  if (folded.includes("720p")) {
    return true;
  }

  if (folded.includes("1080p")) {
    return true;
  }

  return false;
}

function findFlowModelLabel(
  wanted: string,
  choices: readonly string[],
): string | null {
  const foldedWanted = wanted.toLowerCase();

  for (const choice of choices) {
    if (choice.toLowerCase() == foldedWanted) {
      return choice;
    }
  }

  for (const choice of choices) {
    if (choice.toLowerCase().includes(foldedWanted)) {
      return choice;
    }
  }

  return null;
}

async function waitForFreshClip(
  page: ChromeTab,
  knownIds: readonly string[],
  getTopClipUrl: () => string,
  getGenerationStatus: () => FlowGeneration,
): Promise<FlowClip> {
  const startedAt = Date.now();
  let failingSince = 0;
  let candidateId = "";
  let candidateSince = 0;
  let isKnown = false;

  while (Date.now() - startedAt <= generationTimeoutMilliseconds) {
    const mediaUrl = await page.evaluate(getTopClipUrl);
    const topId = pickClipId(mediaUrl);

    isKnown = false;

    for (const knownId of knownIds) {
      if (knownId == topId) {
        isKnown = true;
      }
    }

    const isFresh = topId.length > 0 && isKnown == false;

    if (isFresh && topId == candidateId) {
      const held = Date.now() - candidateSince > clipHoldMilliseconds;
      const settled = Date.now() - startedAt > clipSettleMilliseconds;

      if (held && settled) {
        return { id: topId, url: createClipUrl(topId), index: 0 };
      }
    } else if (isFresh) {
      candidateId = topId;
      candidateSince = Date.now();
    } else {
      candidateId = "";
    }

    const generation = await page.evaluate(getGenerationStatus);
    const isPastSettle = Date.now() - startedAt > clipSettleMilliseconds;
    const isFailedAfterSettle =
      generation.failed == true &&
      generation.generating == false &&
      isPastSettle;

    if (isFailedAfterSettle) {
      if (failingSince == 0) {
        failingSince = Date.now();
      }

      const failedTooLong =
        Date.now() - failingSince > failureConfirmMilliseconds;

      if (failedTooLong) {
        throw new Error("Flow reported a failed generation.");
      }
    } else {
      failingSince = 0;
    }

    const timedOut = Date.now() - startedAt > generationTimeoutMilliseconds;

    if (timedOut) {
      break;
    }

    await setTimeout(generationPollMilliseconds);
  }

  throw new Error("Flow: timed out waiting for the clip to finish rendering.");
}

const FLOW_LIBRARY_WAIT_MILLISECONDS = 8_000;

async function waitForProjectLinks(
  page: ChromeTab,
  listProjectLinks: () => FlowProjectLink[] | null,
  isLiveFlow: boolean,
): Promise<FlowProjectLink[] | null> {
  // Flow home paints the project cards after the page has loaded.
  const deadline = Date.now() + 8_000;
  let projectLinks = await page.evaluate(listProjectLinks);

  while (isLiveFlow && Date.now() < deadline) {
    const hasProjects = projectLinks != null && projectLinks.length > 0;

    if (hasProjects) {
      break;
    }

    await setTimeout(250);
    projectLinks = await page.evaluate(listProjectLinks);
  }

  return projectLinks;
}

async function openGridProject(
  page: ChromeTab,
  listProjectLinks: () => FlowProjectLink[] | null,
): Promise<boolean> {
  if (page.url().includes("/project/")) {
    return false;
  }

  const projectLinks = await page.evaluate(listProjectLinks);

  if (projectLinks == null || projectLinks.length == 0) {
    return false;
  }

  const firstProject = projectLinks[0];

  if (firstProject == null || firstProject.href.length == 0) {
    return false;
  }

  const address = new URL(firstProject.href, page.url()).href;

  await page.goto(address);

  return true;
}

function isFlowPromptShown(): boolean {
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

  const uploaded = await page.pickFiles?.(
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

async function generateFromPromptBox(
  page: ChromeTab,
  prompt: string,
  startImagePath: string,
  listClipMediaUrls: () => string[] | null,
  getTopClipUrl: () => string,
  getGenerationStatus: () => FlowGeneration,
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
      const knownId = pickClipId(knownUrl);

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

  return await waitForFreshClip(
    page,
    knownIds,
    getTopClipUrl,
    getGenerationStatus,
  );
}

export class GoogleFlow {
  readonly homeUrl = "https://flow.google.com/";
  readonly id: string;
  readonly label: string;

  constructor() {
    const flowName = pickFlowName(this.homeUrl);

    this.id = flowName;
    this.label = pickFlowLabel(flowName);
  }

  async listClips(page: ChromeTab): Promise<FlowClip[]> {
    const startedAddress = page.url();
    let mediaUrls = await page.evaluate(this.listClipMediaUrls);
    let openedGridProject = false;

    if (mediaUrls == null && page.url().includes("flow.google.com")) {
      const deadline = Date.now() + FLOW_LIBRARY_WAIT_MILLISECONDS;

      while (mediaUrls == null && Date.now() < deadline) {
        if (
          openedGridProject == false &&
          page.url().includes("/project/") == false
        ) {
          openedGridProject = await openGridProject(
            page,
            this.listProjectLinks,
          );
        }

        await setTimeout(300);
        mediaUrls = await page.evaluate(this.listClipMediaUrls);
      }
    }

    if (mediaUrls == null && openedGridProject == false) {
      openedGridProject = await openGridProject(page, this.listProjectLinks);

      if (openedGridProject) {
        mediaUrls = await page.evaluate(this.listClipMediaUrls);
      }
    }

    if (mediaUrls == null) {
      if (openedGridProject) {
        await page.goto(startedAddress);
      }

      throw new Error("Flow clip list is missing.");
    }

    const clips: FlowClip[] = [];
    const seenIds = new Set<string>();
    let mediaIndex = 0;

    for (const mediaUrl of mediaUrls) {
      const clipId = pickClipId(mediaUrl);
      const isDuplicate = seenIds.has(clipId);
      const isSkipped = clipId.length == 0 || isDuplicate;

      if (isSkipped == false) {
        seenIds.add(clipId);
        clips.push({
          id: clipId,
          url: clipAddress(mediaUrl, clipId),
          index: mediaIndex,
        });
      }

      mediaIndex += 1;
    }

    if (openedGridProject) {
      await page.goto(startedAddress);
    }

    return clips;
  }

  async listProjects(page: ChromeTab): Promise<FlowProject[]> {
    const startedAddress = page.url();
    const isLiveFlow = startedAddress.includes("flow.google.com");
    const isOnProject = startedAddress.includes("/project/");
    const isGridNeeded = isLiveFlow && isOnProject;

    // A project page shows only its own sidebar links; the project grid lives on Flow home.
    if (isGridNeeded) {
      await page.goto(this.homeUrl);
    }

    let projectLinks: FlowProjectLink[] | null = null;

    try {
      projectLinks = await waitForProjectLinks(
        page,
        this.listProjectLinks,
        isLiveFlow,
      );
    } finally {
      if (isGridNeeded) {
        await page.goto(startedAddress);
      }
    }

    if (projectLinks == null) {
      throw new Error("Flow project list is missing.");
    }

    const projects: FlowProject[] = [];
    const seenIds = new Set<string>();

    for (const projectLink of projectLinks) {
      const projectId = pickProjectId(projectLink.href);
      const isDuplicate = seenIds.has(projectId);
      const isSkipped = projectId.length == 0 || isDuplicate;

      if (isSkipped) {
        continue;
      }

      seenIds.add(projectId);

      let title = collapsePageWords(projectLink.title);

      if (title.length == 0) {
        title = projectId;
      }

      projects.push({
        id: projectId,
        title,
        url: `https://flow.google.com/project/${projectId}`,
      });
    }

    return projects;
  }

  async chooseModel(page: ChromeTab, modelName: string): Promise<string> {
    const wanted = modelName.trim();

    if (wanted.length == 0) {
      throw new Error("Pass the model name.");
    }

    const modelButtons = [
      'button[aria-label="Settings trigger"]',
      'button[aria-label="Settings"]',
      'button:has-text("Settings")',
      'button:has-text("Veo")',
    ];
    const startedAddress = page.url();
    let opened = false;
    let openedGridProject = false;
    const isLiveFlow = page.url().includes("flow.google.com");

    // The model control lives on a project page, not on the project grid.
    if (isLiveFlow && page.url().includes("/project/") == false) {
      openedGridProject = await openGridProject(page, this.listProjectLinks);
    }

    let deadline = Date.now();

    if (isLiveFlow) {
      deadline += FLOW_LIBRARY_WAIT_MILLISECONDS;
    }

    // A popover left open by an earlier choice already shows the family button;
    // clicking the trigger again would close it.
    const familyButtonCount = await page.count(
      'button[aria-label="Select model family"]',
    );
    const isPopoverOpen = familyButtonCount > 0;

    if (isPopoverOpen) {
      opened = true;
    }

    while (opened == false) {
      const isOnProject = page.url().includes("/project/");

      if (isLiveFlow && openedGridProject == false && isOnProject == false) {
        openedGridProject = await openGridProject(page, this.listProjectLinks);
      }

      opened = await page.clickFirst(modelButtons);

      if (opened) {
        break;
      }

      if (isLiveFlow == false) {
        break;
      }

      if (Date.now() >= deadline) {
        break;
      }

      await setTimeout(300);
    }

    try {
      if (opened == false) {
        throw new Error("Flow: the model menu was not found.");
      }

      // The settings popover shows the current model; its family menu lists the others.
      const familyMenuOpened = await openFlowModelFamilyMenu(page, isLiveFlow);

      if (familyMenuOpened == false) {
        throw new Error("Flow: the model family menu was not found.");
      }

      const choices = await listShownModelChoices(
        page,
        this.listFlowModelLabels,
        isLiveFlow,
      );
      const chosen = findFlowModelLabel(wanted, choices);

      if (chosen == null) {
        throw new Error(
          `Flow: no model matches "${wanted}". Available: ${choices.join(", ")}`,
        );
      }

      const clicked = await page.clickText(chosen);

      if (clicked == false) {
        throw new Error(
          `Flow: no model matches "${wanted}". Available: ${choices.join(", ")}`,
        );
      }

      return chosen;
    } finally {
      if (opened) {
        await closeFlowModelPopover(page);
      }

      if (openedGridProject) {
        await page.goto(startedAddress);
      }
    }
  }

  async generateClip(
    page: ChromeTab,
    prompt: string,
    startImagePath: string,
  ): Promise<FlowClip> {
    const isPromptBlank = prompt.trim().length == 0;
    const isStartImageBlank = startImagePath.trim().length == 0;

    if (isPromptBlank || isStartImageBlank) {
      throw new Error("Flow generate needs a prompt and a start image.");
    }

    // The new prompt box shows Start and End slots in its own Frames mode, so
    // its presence wins over the older Frames composer check.
    const isPromptBoxShown = await page.evaluate(isFlowPromptShown);
    const framesReady = await page.evaluate(this.isFramesComposerShown);

    if (isPromptBoxShown || framesReady == false) {
      return await generateFromPromptBox(
        page,
        prompt,
        startImagePath,
        this.listClipMediaUrls,
        this.getTopClipUrl,
        this.getGenerationStatus,
      );
    }

    await openFramesMode(page, this.isFramesComposerShown);
    await closeFlowPicker(page, this.isFlowPickerOpen, this.pressEscape);

    const knownClips = await this.listClips(page);
    const knownIds: string[] = [];

    for (const knownClip of knownClips) {
      knownIds.push(knownClip.id);
    }

    let attached = false;
    let attempt = 0;

    while (attempt < attachAttempts && attached == false) {
      try {
        await attachStartImage(page, startImagePath, this.isFlowPickerOpen);
        attached = await page.evaluate(this.isStartFrameShown);
      } catch {
        attached = false;
      }

      if (attached == false) {
        await closeFlowPicker(page, this.isFlowPickerOpen, this.pressEscape);
      }

      attempt += 1;
    }

    if (attached == false) {
      throw new Error(
        "Flow: the Start frame did not attach after retries; aborting before generation.",
      );
    }

    const filled = await page.fill(promptSelectors, prompt);

    if (filled == false) {
      throw new Error("Flow: prompt input not found.");
    }

    const created = await page.clickFirst([createButtonSelector]);

    if (created == false) {
      throw new Error("Flow: could not find the Create button.");
    }

    return await waitForFreshClip(
      page,
      knownIds,
      this.getTopClipUrl,
      this.getGenerationStatus,
    );
  }

  async downloadClips(
    page: ChromeTab,
    directory: string,
    clipId?: string,
  ): Promise<string[]> {
    const clips = await this.listClips(page);
    const clipIds: string[] = [];

    if (clipId != null && clipId.length > 0) {
      clipIds.push(clipId);
    } else {
      for (const clip of clips) {
        clipIds.push(clip.id);
      }
    }

    const savedPaths: string[] = [];
    const failures: string[] = [];
    let status = 0;
    let fileBase64 = "";

    for (const downloadingId of clipIds) {
      const clipUrl = createClipUrl(downloadingId);
      const clipFile = await page.evaluate(this.getClipFile, clipUrl);

      status = 0;
      fileBase64 = "";

      if (clipFile != null) {
        status = clipFile.status;
        fileBase64 = clipFile.fileBase64;
      }

      const isStatusFailed = status < 200 || status >= 300;
      const isFileEmpty = fileBase64.length == 0;

      if (clipFile == null || isStatusFailed || isFileEmpty) {
        failures.push(
          `Flow clip download failed (${status}) for ${downloadingId}`,
        );
        continue;
      }

      // The clip id comes from a page address, so it must not name a path outside the folder.
      const savedPath = findPathInsideFolder(directory, `${downloadingId}.mp4`);

      if (savedPath == null) {
        failures.push(`Flow clip id is not a safe file name: ${downloadingId}`);
        continue;
      }

      await mkdir(directory, { recursive: true });
      await writeFile(savedPath, Buffer.from(fileBase64, "base64"));
      savedPaths.push(savedPath);
    }

    if (failures.length == 1) {
      const onlyFailure = failures[0];

      if (onlyFailure != null) {
        throw new Error(onlyFailure);
      }
    }

    if (failures.length > 1) {
      throw new Error("Some downloads failed.");
    }

    return savedPaths;
  }

  async renameClip(
    page: ChromeTab,
    clipId: string,
    nextName: string,
  ): Promise<void> {
    await openClipMenu(page, clipId, this.tagFlowControl);
    await clickFlowControl(page, "Rename");
    await submitFlowRename(page, nextName, this.pressEscape);
  }

  async deleteClip(page: ChromeTab, clipId: string): Promise<void> {
    await openClipMenu(page, clipId, this.tagFlowControl);
    await clickFlowControl(page, "Move to trash");
    await confirmFlowDialog(page, this.getFlowConfirmLabel);
  }

  // The scene menu adds the clip. Flow does not type the prompt.
  async extendClip(
    page: ChromeTab,
    clipId: string,
    prompt: string,
  ): Promise<void> {
    const isPromptBlank = prompt.trim().length == 0;

    if (isPromptBlank) {
      throw new Error("Flow extend needs a prompt.");
    }

    await openClipMenu(page, clipId, this.tagFlowControl);
    await clickFlowControl(page, "Add to scene");
  }

  async reuseClip(page: ChromeTab, clipId: string): Promise<void> {
    await openClipMenu(page, clipId, this.tagFlowControl);
    await clickFlowControl(page, "Add to prompt");
  }

  async renameProject(page: ChromeTab, nextName: string): Promise<void> {
    await openProjectMenu(page, this.tagFlowControl);
    await clickFlowControl(page, "Rename");
    await submitFlowRename(page, nextName, this.pressEscape);
  }

  async deleteProject(page: ChromeTab): Promise<void> {
    await openProjectMenu(page, this.tagFlowControl);
    await clickFlowControl(page, "Delete");
    await confirmFlowDialog(page, this.getFlowConfirmLabel);
  }

  async listIngredients(page: ChromeTab): Promise<FlowIngredient[]> {
    const startedAddress = page.url();
    let mediaUrls = await page.evaluate(this.listIngredientMediaUrls);
    let openedGridProject = false;

    if (mediaUrls == null && page.url().includes("flow.google.com")) {
      const deadline = Date.now() + FLOW_LIBRARY_WAIT_MILLISECONDS;

      while (mediaUrls == null && Date.now() < deadline) {
        if (
          openedGridProject == false &&
          page.url().includes("/project/") == false
        ) {
          openedGridProject = await openGridProject(
            page,
            this.listProjectLinks,
          );
        }

        await setTimeout(300);
        mediaUrls = await page.evaluate(this.listIngredientMediaUrls);
      }
    }

    if (mediaUrls == null && openedGridProject == false) {
      openedGridProject = await openGridProject(page, this.listProjectLinks);

      if (openedGridProject) {
        mediaUrls = await page.evaluate(this.listIngredientMediaUrls);
      }
    }

    if (mediaUrls == null) {
      if (openedGridProject) {
        await page.goto(startedAddress);
      }

      throw new Error("Flow ingredient list is missing.");
    }

    const ingredients: FlowIngredient[] = [];
    const seenIds = new Set<string>();
    let mediaIndex = 0;

    for (const mediaUrl of mediaUrls) {
      const ingredientId = pickClipId(mediaUrl);
      const isDuplicate = seenIds.has(ingredientId);
      const isSkipped = ingredientId.length == 0 || isDuplicate;

      if (isSkipped == false) {
        seenIds.add(ingredientId);
        ingredients.push({
          id: ingredientId,
          url: createClipUrl(ingredientId),
          index: mediaIndex,
        });
      }

      mediaIndex += 1;
    }

    if (openedGridProject) {
      await page.goto(startedAddress);
    }

    return ingredients;
  }

  async removeIngredient(page: ChromeTab, ingredientId: string): Promise<void> {
    const tagged = await page.evaluate(this.tagIngredientRemove, ingredientId);

    if (tagged != true) {
      throw new Error(`Flow ingredient not found: ${ingredientId}`);
    }

    const clicked = await page.clickFirst([ingredientRemoveSelector]);

    if (clicked == false) {
      throw new Error(`Flow ingredient not found: ${ingredientId}`);
    }
  }

  async clearIngredients(page: ChromeTab): Promise<number> {
    let removed = 0;
    let guard = 0;

    while (guard < clearIngredientLimit) {
      const ingredients = await this.listIngredients(page);
      const firstIngredient = ingredients[0];

      if (firstIngredient == null) {
        break;
      }

      await this.removeIngredient(page, firstIngredient.id);
      removed += 1;
      guard += 1;
      await setTimeout(ingredientSettleMilliseconds);
    }

    return removed;
  }

  readonly listClipMediaUrls = function listClipMediaUrls(): string[] | null {
    // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
    // Keep every helper inline so no nested named function is rewritten during bundling.
    const editor = document.querySelector('[data-slate-editor="true"]');
    const videos = document.querySelectorAll("video");
    const mediaUrls: string[] = [];
    let videoUrl = "";

    // The media library shows clips as images, not only as video tags.
    for (const image of document.querySelectorAll("img")) {
      videoUrl = image.getAttribute("src") ?? "";

      const isLibraryClip = videoUrl.includes("/asb/");
      const isRedirectClip = videoUrl.includes("getMediaUrlRedirect");

      if (isLibraryClip == false && isRedirectClip == false) {
        continue;
      }

      mediaUrls.push(videoUrl);
    }

    if (mediaUrls.length > 0) {
      return mediaUrls;
    }

    const isStudioMissing = editor == null && videos.length == 0;

    if (isStudioMissing) {
      return null;
    }

    for (const video of videos) {
      videoUrl = video.getAttribute("src") ?? "";

      if (videoUrl.length == 0) {
        const mediaFile = video.querySelector("source");

        if (mediaFile != null) {
          videoUrl = mediaFile.getAttribute("src") ?? "";
        }
      }

      mediaUrls.push(videoUrl);
    }

    return mediaUrls;
  };

  readonly listProjectLinks = function listProjectLinks():
    | FlowProjectLink[]
    | null {
    // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
    // Keep every helper inline so no nested named function is rewritten during bundling.
    const links = document.querySelectorAll('a[href*="/project/"]');
    const editor = document.querySelector('[data-slate-editor="true"]');
    const onFlow =
      location.hostname == "flow.google.com" ||
      location.pathname.includes("/fx/tools/flow");
    const isStudioMissing =
      links.length == 0 && editor == null && onFlow == false;

    if (isStudioMissing) {
      return null;
    }

    const projectLinks: FlowProjectLink[] = [];

    for (const link of links) {
      // The sidebar links back to the open project, and the account link carries it in its return address.
      const isSidebarLink =
        link.closest("nav, aside, [role='navigation']") != null;
      const isOtherSite =
        link instanceof HTMLAnchorElement && link.hostname != location.hostname;

      if (isSidebarLink || isOtherSite) {
        continue;
      }

      // A project card keeps its name beside the link, not inside it.
      const card = link.closest("flow-project-card");
      const cardTitle = card?.querySelector(".project-title-text")?.textContent;
      const href = link.getAttribute("href") ?? "";
      let title = link.textContent ?? "";

      if (cardTitle != null) {
        title = cardTitle;
      }

      projectLinks.push({ href, title });
    }

    return projectLinks;
  };

  readonly listIngredientMediaUrls = function listIngredientMediaUrls():
    | string[]
    | null {
    // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
    // Keep every helper inline so no nested named function is rewritten during bundling.
    const promptBox = document.querySelector("flow-base-prompt-box");

    if (promptBox != null) {
      const promptImages = promptBox.querySelectorAll("img");
      const promptUrls: string[] = [];

      for (const promptImage of promptImages) {
        const promptUrl = promptImage.getAttribute("src") ?? "";

        if (promptUrl.length == 0) {
          continue;
        }

        promptUrls.push(promptUrl);
      }

      return promptUrls;
    }

    let root = document.querySelector('[data-slate-editor="true"]');

    if (root == null) {
      return null;
    }

    let climbed = 0;
    let parent = root.parentElement;

    // Six parents up from the Slate editor is the ingredient strip.
    while (climbed < 6 && parent != null) {
      root = parent;
      parent = root.parentElement;
      climbed += 1;
    }

    const images = root.querySelectorAll("img");
    const mediaUrls: string[] = [];
    let alt = "";
    let imageUrl = "";

    for (const image of images) {
      alt = image.getAttribute("alt") ?? "";

      if (alt.toLowerCase().includes("in your collection") == false) {
        continue;
      }

      imageUrl = image.getAttribute("src") ?? "";
      mediaUrls.push(imageUrl);
    }

    return mediaUrls;
  };

  readonly tagFlowControl = function tagFlowControl(
    menuMark: FlowMenuMark,
  ): boolean {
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
  };

  readonly tagIngredientRemove = function tagIngredientRemove(
    ingredientId: string,
  ): boolean {
    // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
    // Keep every helper inline so no nested named function is rewritten during bundling.
    let root = document.querySelector('[data-slate-editor="true"]');

    if (root == null) {
      return false;
    }

    let climbed = 0;
    let parent = root.parentElement;

    // Six parents up from the Slate editor is the ingredient strip.
    while (climbed < 6 && parent != null) {
      root = parent;
      parent = root.parentElement;
      climbed += 1;
    }

    const images = root.querySelectorAll("img");
    let image: Element | null = null;
    let alt = "";
    let imageUrl = "";

    for (const candidate of images) {
      alt = candidate.getAttribute("alt") ?? "";
      imageUrl = candidate.getAttribute("src") ?? "";

      if (alt.toLowerCase().includes("in your collection") == false) {
        continue;
      }

      if (imageUrl.includes(ingredientId) == false) {
        continue;
      }

      image = candidate;
      break;
    }

    if (image == null) {
      return false;
    }

    let tile: Element | null = image;
    let tileClimbed = 0;

    while (tileClimbed < 4 && tile.parentElement != null) {
      tile = tile.parentElement;
      tileClimbed += 1;
    }

    const oldMarks = root.querySelectorAll("[data-bridge-ingredient-remove]");

    for (const oldMark of oldMarks) {
      oldMark.removeAttribute("data-bridge-ingredient-remove");
    }

    const buttons = tile.querySelectorAll('button, [role="button"]');
    let buttonLabel = "";

    for (const button of buttons) {
      buttonLabel = button.textContent ?? "";

      if (buttonLabel.toLowerCase().includes("cancel") == false) {
        continue;
      }

      button.setAttribute("data-bridge-ingredient-remove", "1");

      return true;
    }

    return false;
  };

  readonly listFlowModelLabels = function listFlowModelLabels(): string[] {
    // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
    // Keep every helper inline so no nested named function is rewritten during bundling.
    const labels: string[] = [];
    const nodes = document.querySelectorAll(
      '[role="menuitem"], [role="option"]',
    );
    let shownLabel = "";
    let wasPreviousSpace = false;

    for (const node of nodes) {
      const spacedLabel = node.textContent ?? "";

      shownLabel = "";
      wasPreviousSpace = false;

      for (const character of spacedLabel) {
        const isSpace = " \n\r\t\f\v\u00a0".includes(character);

        if (isSpace) {
          wasPreviousSpace = shownLabel.length > 0;
          continue;
        }

        if (wasPreviousSpace) {
          shownLabel += " ";
        }

        wasPreviousSpace = false;
        shownLabel += character;
      }

      if (shownLabel.length == 0) {
        continue;
      }

      labels.push(shownLabel);
    }

    return labels;
  };

  readonly getFlowConfirmLabel = function getFlowConfirmLabel(): string {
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
  };

  readonly pressEscape = function pressEscape(): boolean {
    // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
    // Keep every helper inline so no nested named function is rewritten during bundling.
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );

    return true;
  };

  readonly isFramesComposerShown = function isFramesComposerShown(): boolean {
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
  };

  readonly isFlowPickerOpen = function isFlowPickerOpen(): boolean {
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
  };

  readonly isStartFrameShown = function isStartFrameShown(): boolean {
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
  };

  readonly getTopClipUrl = function getTopClipUrl(): string {
    // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
    // Keep every helper inline so no nested named function is rewritten during bundling.
    const videos = document.querySelectorAll("video");
    let bestUrl = "";
    let bestTop = 0;
    let bestLeft = 0;
    let found = false;
    let videoUrl = "";
    let top = 0;
    let left = 0;
    let width = 0;

    for (const video of videos) {
      const rect = video.getBoundingClientRect();

      width = rect.width;

      if (width <= 100) {
        continue;
      }

      videoUrl = video.getAttribute("src") ?? "";

      if (videoUrl.length == 0) {
        const mediaFile = video.querySelector("source");

        if (mediaFile != null) {
          videoUrl = mediaFile.getAttribute("src") ?? "";
        }
      }

      top = rect.top;
      left = rect.left;

      const isHigher = found == false || top < bestTop;
      const isFurtherLeft = top == bestTop && left < bestLeft;

      if (isHigher == false && isFurtherLeft == false) {
        continue;
      }

      found = true;
      bestTop = top;
      bestLeft = left;
      bestUrl = videoUrl;
    }

    if (bestUrl.length > 0) {
      return bestUrl;
    }

    for (const image of document.querySelectorAll("img")) {
      const rect = image.getBoundingClientRect();

      width = rect.width;

      if (width <= 100) {
        continue;
      }

      videoUrl = image.getAttribute("src") ?? "";

      if (videoUrl.includes("/asb/") == false) {
        continue;
      }

      top = rect.top;
      left = rect.left;

      const imageIsHigher = found == false || top < bestTop;
      const imageIsFurtherLeft = top == bestTop && left < bestLeft;

      if (imageIsHigher == false && imageIsFurtherLeft == false) {
        continue;
      }

      found = true;
      bestTop = top;
      bestLeft = left;
      bestUrl = videoUrl;
    }

    return bestUrl;
  };

  readonly getGenerationStatus =
    function getGenerationStatus(): FlowGeneration {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      let pageCopy = "";

      // Only the words on screen show that a render is busy or failed.
      if (document.body != null) {
        // biome-ignore lint/performance/useDomNodeTextContent: hidden nodes must not count as progress
        pageCopy = document.body.innerText;
      }

      // A progress percent on the page: one or two digits before "%", as a word of its own.
      // Example: "Rendering 12%" -> "12%". "123%" does not count.
      let percent = "";
      let percentSign = pageCopy.indexOf("%");

      while (percentSign >= 0 && percent.length == 0) {
        let digitStart = percentSign;

        while (digitStart > 0 && percentSign - digitStart < 3) {
          const digit = pageCopy[digitStart - 1] ?? "";
          const isDigit = digit >= "0" && digit <= "9";

          if (isDigit == false) {
            break;
          }

          digitStart -= 1;
        }

        const digitCount = percentSign - digitStart;
        const before = pageCopy[digitStart - 1] ?? " ";
        const lowerBefore = before.toLowerCase();
        const isWordBefore =
          (lowerBefore >= "a" && lowerBefore <= "z") ||
          (before >= "0" && before <= "9") ||
          before == "_";
        const isPercent =
          digitCount >= 1 && digitCount <= 2 && isWordBefore == false;

        if (isPercent) {
          percent = pageCopy.slice(digitStart, percentSign + 1);
        }

        percentSign = pageCopy.indexOf("%", percentSign + 1);
      }

      const lowerCopy = pageCopy.toLowerCase();
      // Busy copy while Veo is rendering. Example: "Generating" or "12%".
      const busyPhrases = [
        "generating",
        "rendering",
        "dreaming",
        "in progress",
      ];
      let generating = percent.length > 0;

      for (const phrase of busyPhrases) {
        if (lowerCopy.includes(phrase)) {
          generating = true;
        }
      }

      // A real failure banner, not a lone Failed label. Example: "generation failed".
      const failurePhrases = [
        "generation failed",
        "failed to generate",
        "couldn't generate",
        "couldn’t generate",
        "couldnt generate",
        "something went wrong",
        "an error occurred",
      ];
      let failed = false;

      for (const phrase of failurePhrases) {
        if (lowerCopy.includes(phrase)) {
          failed = true;
        }
      }

      return {
        generating,
        failed,
        percent,
      };
    };

  readonly getClipFile = async function getClipFile(
    clipUrl: string,
  ): Promise<FlowClipFile> {
    // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
    // Keep every helper inline so no nested named function is rewritten during bundling.
    const clipReply = await fetch(clipUrl);
    const status = clipReply.status;

    if (clipReply.ok == false) {
      return { status, fileBase64: "" };
    }

    const clipBuffer = await clipReply.arrayBuffer();
    const clipBytes = new Uint8Array(clipBuffer);
    let binary = "";

    for (const byte of clipBytes) {
      binary += String.fromCharCode(byte);
    }

    return { status, fileBase64: btoa(binary) };
  };
}

export const flow = new GoogleFlow();
