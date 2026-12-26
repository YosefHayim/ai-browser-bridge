// Picks an effort level in a site's model menu. Claude shows an "Effort" item
// in the model menu. Its submenu lists the levels. The level stays set on the
// account until someone changes it again.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  confirmListedModel,
  type ListedModelClick,
  pickListedMenuName,
} from "@/providers/shared-page/browser-chat.ts";

export interface EffortMenu {
  openSelectors: readonly string[];
  selectedSelector: string;
  submenuItemSelector: string;
  submenuName: string;
  levelSelector: string;
}

const EFFORT_OPEN_WAIT_MILLISECONDS = 3_000;
const EFFORT_READ_WAIT_MILLISECONDS = 2_000;
const EFFORT_WARNING_WAIT_MILLISECONDS = 1_500;
const EFFORT_POLL_MILLISECONDS = 250;

// Playwright serializes this function into the page, where tsx's __name helper is unavailable.
// Keep every helper inline so no nested named function is rewritten during bundling.
export function getEffortLevels(levelSelector: string): string[] {
  const levels: string[] = [];
  const levelNodes = document.querySelectorAll(levelSelector);
  let innerNode: Element | null = null;
  let levelName = "";

  for (const levelNode of levelNodes) {
    // The name is the first innermost element. A badge such as "Recommended" comes after it.
    innerNode = levelNode;

    while (innerNode.firstElementChild != null) {
      innerNode = innerNode.firstElementChild;
    }

    levelName = (innerNode.textContent ?? "").trim();

    if (levelName.length == 0) {
      continue;
    }

    levels.push(levelName);
  }

  return levels;
}

// Playwright serializes this function into the page, where tsx's __name helper is unavailable.
// Keep every helper inline so no nested named function is rewritten during bundling.
export function clickEffortLevel(listedClick: ListedModelClick): boolean {
  const levelNodes = document.querySelectorAll(listedClick.choiceSelector);
  let innerNode: Element | null = null;
  let levelName = "";

  for (const levelNode of levelNodes) {
    innerNode = levelNode;

    while (innerNode.firstElementChild != null) {
      innerNode = innerNode.firstElementChild;
    }

    levelName = (innerNode.textContent ?? "").trim();

    if (levelName != listedClick.choiceName) {
      continue;
    }

    if (levelNode instanceof HTMLElement == false) {
      continue;
    }

    levelNode.click();

    return true;
  }

  return false;
}

export async function chooseEffortLevel(
  page: ChromeTab,
  menu: EffortMenu,
  siteLabel: string,
  requestedLevel: string,
): Promise<void> {
  await openModelMenu(page, menu, siteLabel);
  await openEffortSubmenu(page, menu, siteLabel);

  const levels = await readEffortLevels(page, menu);

  if (levels.length == 0) {
    throw new Error(
      `Could not read the effort levels on this ${siteLabel} page.`,
    );
  }

  const chosenLevel = pickListedMenuName(levels, requestedLevel);

  if (chosenLevel == null) {
    await page.pressEscape();

    throw new Error(
      `Could not choose effort ${requestedLevel} on this ${siteLabel} page. Available efforts: ${levels.join(", ")}.`,
    );
  }

  const didClick = await page.evaluate(clickEffortLevel, {
    choiceSelector: menu.levelSelector,
    choiceName: chosenLevel,
  });

  if (didClick == false) {
    throw new Error(
      `Could not choose effort ${chosenLevel} on this ${siteLabel} page.`,
    );
  }

  await acceptHeavyLevelWarning(page, chosenLevel);

  // The model button shows the level after the model name, as in "Opus 5.5 High".
  await confirmListedModel(page, menu.selectedSelector, chosenLevel, siteLabel);
}

// Only these levels open a dialog, such as "Most tasks don't need Extra", with
// a "Use Extra" button next to "Use Medium". The level is set only after that button.
const levelsWithWarning = ["extra", "max"];

// The click is limited to a dialog and needs the exact button text, so a
// button elsewhere on the page can never be taken for it.
async function acceptHeavyLevelWarning(
  page: ChromeTab,
  chosenLevel: string,
): Promise<void> {
  const hasWarning = levelsWithWarning.includes(chosenLevel.toLowerCase());

  if (hasWarning == false) {
    return;
  }

  const buttonName = JSON.stringify(`Use ${chosenLevel}`);
  const buttonSelectors = [
    `[role="dialog"] button:text-is(${buttonName})`,
    `[role="alertdialog"] button:text-is(${buttonName})`,
  ];
  const deadline = Date.now() + EFFORT_WARNING_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    const didAccept = await page.clickFirst(buttonSelectors);

    if (didAccept) {
      return;
    }

    await setTimeout(EFFORT_POLL_MILLISECONDS);
  }
}

async function openModelMenu(
  page: ChromeTab,
  menu: EffortMenu,
  siteLabel: string,
): Promise<void> {
  const deadline = Date.now() + EFFORT_OPEN_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    const didOpen = await page.clickFirst(menu.openSelectors);

    if (didOpen) {
      return;
    }

    await setTimeout(EFFORT_POLL_MILLISECONDS);
  }

  throw new Error(`Could not open the ${siteLabel} model list.`);
}

async function openEffortSubmenu(
  page: ChromeTab,
  menu: EffortMenu,
  siteLabel: string,
): Promise<void> {
  // The menu paints after the click. Models with no effort levels never show the item.
  const deadline = Date.now() + EFFORT_OPEN_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    const submenuCount = await page.count(menu.submenuItemSelector);
    const hasSubmenu = submenuCount > 0;

    if (hasSubmenu) {
      const didOpen = await page.clickText(menu.submenuName);

      if (didOpen) {
        return;
      }
    }

    await setTimeout(EFFORT_POLL_MILLISECONDS);
  }

  await page.pressEscape();

  throw new Error(
    `The model on this ${siteLabel} page has no ${menu.submenuName} levels.`,
  );
}

async function readEffortLevels(
  page: ChromeTab,
  menu: EffortMenu,
): Promise<string[]> {
  const deadline = Date.now() + EFFORT_READ_WAIT_MILLISECONDS;
  let levels = await page.evaluate(getEffortLevels, menu.levelSelector);

  while (levels.length == 0 && Date.now() < deadline) {
    await setTimeout(EFFORT_POLL_MILLISECONDS);
    levels = await page.evaluate(getEffortLevels, menu.levelSelector);
  }

  return levels;
}
