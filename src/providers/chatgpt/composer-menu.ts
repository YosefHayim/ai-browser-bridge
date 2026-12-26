// Reads the model and reasoning choices on the open ChatGPT page and picks one.
// The names come from that page. A name that is not shown is refused.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  clickListedModel,
  confirmListedModel,
  getListedModelNames,
  pickListedMenuName,
} from "@/providers/shared-page/browser-chat.ts";

export type ComposerMenu = "model" | "reasoning";

export interface ComposerMenus {
  model: string[];
  reasoning: string[];
}

const modelSwitcherButton = '[data-testid="model-switcher-dropdown-button"]';

const pickerTriggers = [
  modelSwitcherButton,
  '[data-testid*="model-switcher"]',
  '[data-testid*="model-selector"]',
  'button[aria-label*="model" i]',
];

export const modelChoiceSelector = [
  '[data-model-picker-view] [role="menuitemradio"]',
  '[data-testid*="model-switcher"] [role="option"]',
  '[data-testid="composer-intelligence-picker-content"] [role="option"]',
].join(", ");

const reasoningChoiceSelector = [
  '[role="radiogroup"] [role="radio"]',
  '[data-reasoning-slider] [role="option"]',
  '[data-testid*="reasoning"] [role="option"]',
  '[data-testid*="reasoning"] [role="radio"]',
].join(", ");

export async function getComposerMenu(
  page: ChromeTab,
  menu: ComposerMenu,
): Promise<string[]> {
  let menus = await getMountedMenus(page, menu);
  let choices = menus[menu];

  if (choices.length > 0) {
    return choices;
  }

  await page.clickFirst(pickerTriggers);
  await setTimeout(300);

  menus = await getMountedMenus(page, menu);
  choices = menus[menu];

  return choices;
}

export async function chooseComposerOption(
  page: ChromeTab,
  menu: ComposerMenu,
  choiceName: string,
): Promise<void> {
  let menus = await getMountedMenus(page, menu);
  let choices = menus[menu];
  let chosenChoice = pickListedMenuName(choices, choiceName);
  let didClick = false;

  if (chosenChoice == null) {
    await page.clickFirst(pickerTriggers);
    await setTimeout(300);

    menus = await getMountedMenus(page, menu);
    choices = menus[menu];
    chosenChoice = requireComposerChoice(menu, choiceName, choices);
  }

  if (menu == "reasoning") {
    const moved = await choosePowerLevel(page, chosenChoice);

    if (moved == false) {
      throw new Error(`Could not choose ${chosenChoice} on this ChatGPT page.`);
    }

    return;
  }

  const choiceSelector = modelChoiceSelector;

  didClick = await page.evaluate(clickListedModel, {
    choiceSelector,
    choiceName: chosenChoice,
  });

  if (didClick == false) {
    await page.clickFirst(pickerTriggers);
    await setTimeout(300);
    didClick = await page.evaluate(clickListedModel, {
      choiceSelector,
      choiceName: chosenChoice,
    });
  }

  if (didClick == false) {
    throw new Error(`Could not choose ${chosenChoice} on this ChatGPT page.`);
  }

  if (menu == "model") {
    await confirmListedModel(
      page,
      modelSwitcherButton,
      chosenChoice,
      "ChatGPT",
      modelChoiceSelector,
    );
  }
}

export function requireComposerChoice(
  menu: ComposerMenu,
  requested: string,
  choices: string[],
): string {
  const chosenChoice = pickListedMenuName(choices, requested);

  if (chosenChoice != null) {
    return chosenChoice;
  }

  if (choices.length == 0) {
    throw new Error(
      `Could not read the ${getComposerMenuLabel(menu)} menu on this ChatGPT page.`,
    );
  }

  throw new Error(describeMissingChoice(menu, requested, choices));
}

function describeMissingChoice(
  menu: ComposerMenu,
  requested: string,
  choices: string[],
): string {
  const menuName = getComposerMenuLabel(menu);
  const available = choices.join(", ");

  return `${requested} is not a ${menuName} on this page. Available ${menuName}s: ${available}.`;
}

function getComposerMenuLabel(menu: ComposerMenu): string {
  if (menu == "model") {
    return "model";
  }

  return "reasoning level";
}

async function getMountedMenus(
  page: ChromeTab,
  menu: ComposerMenu,
): Promise<ComposerMenus> {
  const model = await page.evaluate(getListedModelNames, modelChoiceSelector);
  let reasoning = await page.evaluate(
    getListedModelNames,
    reasoningChoiceSelector,
  );

  if (menu == "reasoning" && reasoning.length == 0) {
    reasoning = await listPowerLevels(page);
  }

  return { model, reasoning };
}

async function choosePowerLevel(
  page: ChromeTab,
  choiceName: string,
): Promise<boolean> {
  const start = await page.evaluate(getPowerLevel);

  if (start == null) {
    return false;
  }

  const wanted = choiceName.toLocaleLowerCase();

  if (start.name.toLocaleLowerCase() == wanted) {
    return true;
  }

  let current = start;
  let found = false;

  while (found == false && current.now > current.min) {
    const moved = await page.evaluate(pressPowerArrow, "ArrowLeft");

    if (moved == false) {
      break;
    }

    await setTimeout(150);

    const next = await page.evaluate(getPowerLevel);

    if (next == null || next.now == current.now) {
      break;
    }

    current = next;
    found = current.name.toLocaleLowerCase() == wanted;
  }

  while (found == false && current.now < current.max) {
    const moved = await page.evaluate(pressPowerArrow, "ArrowRight");

    if (moved == false) {
      break;
    }

    await setTimeout(150);

    const next = await page.evaluate(getPowerLevel);

    if (next == null || next.now == current.now) {
      break;
    }

    current = next;
    found = current.name.toLocaleLowerCase() == wanted;
  }

  if (found) {
    return true;
  }

  while (current.now > start.now) {
    const moved = await page.evaluate(pressPowerArrow, "ArrowLeft");

    if (moved == false) {
      break;
    }

    await setTimeout(150);

    const next = await page.evaluate(getPowerLevel);

    if (next == null || next.now == current.now) {
      break;
    }

    current = next;
  }

  while (current.now < start.now) {
    const moved = await page.evaluate(pressPowerArrow, "ArrowRight");

    if (moved == false) {
      break;
    }

    await setTimeout(150);

    const next = await page.evaluate(getPowerLevel);

    if (next == null || next.now == current.now) {
      break;
    }

    current = next;
  }

  return false;
}

async function listPowerLevels(page: ChromeTab): Promise<string[]> {
  const start = await page.evaluate(getPowerLevel);

  if (start == null) {
    return [];
  }

  const levels: string[] = [];
  let current = start;

  while (current.now > current.min) {
    const moved = await page.evaluate(pressPowerArrow, "ArrowLeft");

    if (moved == false) {
      break;
    }

    await setTimeout(150);

    const next = await page.evaluate(getPowerLevel);

    if (next == null || next.now == current.now) {
      break;
    }

    current = next;
  }

  levels.push(current.name);

  while (current.now < current.max) {
    const moved = await page.evaluate(pressPowerArrow, "ArrowRight");

    if (moved == false) {
      break;
    }

    await setTimeout(150);

    const next = await page.evaluate(getPowerLevel);

    if (next == null || next.now == current.now) {
      break;
    }

    current = next;
    levels.push(current.name);
  }

  while (current.now > start.now) {
    const moved = await page.evaluate(pressPowerArrow, "ArrowLeft");

    if (moved == false) {
      break;
    }

    await setTimeout(150);

    const next = await page.evaluate(getPowerLevel);

    if (next == null || next.now == current.now) {
      break;
    }

    current = next;
  }

  return levels;
}

function getPowerLevel(): {
  name: string;
  now: number;
  min: number;
  max: number;
} | null {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const slider = document.querySelector("[role='slider']");

  if (slider == null) {
    return null;
  }

  const now = Number(slider.getAttribute("aria-valuenow"));
  const min = Number(slider.getAttribute("aria-valuemin"));
  const max = Number(slider.getAttribute("aria-valuemax"));
  const statuses = document.querySelectorAll("[role='status']");
  let statusWords = "";

  for (const status of statuses) {
    const candidate = status.textContent ?? "";

    // "High, 3 of 3." A loading status such as "Loading chats" has no comma.
    if (candidate.includes(",") == false) {
      continue;
    }

    statusWords = candidate;
    break;
  }

  let name = "";
  let wasPreviousSpace = false;

  for (const character of statusWords) {
    const isSpace = " \n\r\t\f\v\u00a0".includes(character);

    if (isSpace) {
      wasPreviousSpace = name.length > 0;
      continue;
    }

    if (wasPreviousSpace) {
      name += " ";
    }

    wasPreviousSpace = false;
    name += character;
  }

  const comma = name.indexOf(",");

  if (comma > 0) {
    name = name.slice(0, comma);
  }

  if (name.length == 0) {
    return null;
  }

  if (Number.isFinite(now) == false) {
    return null;
  }

  if (Number.isFinite(min) == false) {
    return null;
  }

  if (Number.isFinite(max) == false) {
    return null;
  }

  return { name, now, min, max };
}

function pressPowerArrow(key: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const slider = document.querySelector("[role='slider']");

  if (slider == null) {
    return false;
  }

  const target = slider.parentElement;

  if (target instanceof HTMLElement == false) {
    return false;
  }

  target.focus();
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
  );

  return true;
}
