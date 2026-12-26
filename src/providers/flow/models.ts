// Chooses a model from the Flow model menu.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  FLOW_LIBRARY_WAIT_MILLISECONDS,
  openFirstProject,
} from "./projects.ts";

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
  isLiveFlow: boolean,
): Promise<string[]> {
  // The family menu opens a moment after the click.
  const menuWaitMilliseconds = 3_000;
  const deadline = Date.now() + menuWaitMilliseconds;

  while (true) {
    const labels = await page.evaluate(listFlowModelLabels);
    const choices = parseFlowModelLabels(labels);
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

function parseFlowModelLabels(labels: unknown): string[] {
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

export async function chooseModel(
  page: ChromeTab,
  modelName: string,
): Promise<string> {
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
  let hasOpenedFirstProject = false;
  const isLiveFlow = page.url().includes("flow.google.com");

  // The model control lives on a project page, not on the project grid.
  if (isLiveFlow && page.url().includes("/project/") == false) {
    hasOpenedFirstProject = await openFirstProject(page);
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

    if (isLiveFlow && hasOpenedFirstProject == false && isOnProject == false) {
      hasOpenedFirstProject = await openFirstProject(page);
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

    const choices = await listShownModelChoices(page, isLiveFlow);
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

    if (hasOpenedFirstProject) {
      await page.goto(startedAddress);
    }
  }
}

function listFlowModelLabels(): string[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const labels: string[] = [];
  const nodes = document.querySelectorAll('[role="menuitem"], [role="option"]');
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
}
