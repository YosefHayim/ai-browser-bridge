// Reads the model and reasoning choices on the open ChatGPT page and picks one.
// The names come from that page. A name that is not shown is refused.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

export type ComposerMenu = "model" | "reasoning";

export interface ComposerMenus {
  model: string[];
  reasoning: string[];
}

const pickerTriggers = [
  '[data-testid="model-switcher-dropdown-button"]',
  '[data-testid*="model-switcher"]',
  '[data-testid*="model-selector"]',
  'button[aria-label*="model" i]',
];

export async function getComposerMenu(
  page: ChromeTab,
  menu: ComposerMenu,
): Promise<string[]> {
  var menus = await getMountedMenus(page);
  var choices = menus[menu];

  if (choices.length > 0) return choices;

  await page.clickFirst(pickerTriggers);

  menus = await getMountedMenus(page);
  choices = menus[menu];

  return choices;
}

export async function chooseComposerOption(
  page: ChromeTab,
  menu: ComposerMenu,
  choiceName: string,
): Promise<void> {
  var menus = await getMountedMenus(page);
  var choices = menus[menu];
  var chosenChoice = listedChoice(choices, choiceName);
  var didClick = false;

  if (chosenChoice == null) {
    await page.clickFirst(pickerTriggers);

    menus = await getMountedMenus(page);
    choices = menus[menu];
    chosenChoice = requireComposerChoice(menu, choiceName, choices);
  }

  didClick = await page.clickLabel(chosenChoice);

  if (didClick == false) {
    await page.clickFirst(pickerTriggers);
    didClick = await page.clickLabel(chosenChoice);
  }

  if (didClick == false) {
    throw new Error(`Could not choose ${chosenChoice} on this ChatGPT page.`);
  }

  if (menu == "model") await confirmComposerModel(page, chosenChoice);
}

const MODEL_CONFIRM_WAIT_MILLISECONDS = 2_000;
const MODEL_CONFIRM_POLL_MILLISECONDS = 200;

async function confirmComposerModel(
  page: ChromeTab,
  chosenChoice: string,
): Promise<void> {
  const deadline = Date.now() + MODEL_CONFIRM_WAIT_MILLISECONDS;
  const wanted = chosenChoice.toLocaleLowerCase();

  while (true) {
    const shown = await page.evaluate(readComposerSwitcherLabel);
    const showsChosenName =
      typeof shown == "string" && shown.toLocaleLowerCase().includes(wanted);

    if (showsChosenName) return;

    if (Date.now() >= deadline) {
      throw new Error(
        `Could not confirm ${chosenChoice} on this ChatGPT page.`,
      );
    }

    await setTimeout(MODEL_CONFIRM_POLL_MILLISECONDS);
  }
}

function readComposerSwitcherLabel(): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const switcher = document.querySelector(
    '[data-testid="model-switcher-dropdown-button"]',
  );

  if (switcher == null) return "";

  return switcher.textContent ?? "";
}

export function requireComposerChoice(
  menu: ComposerMenu,
  requested: string,
  choices: string[],
): string {
  const chosenChoice = listedChoice(choices, requested);

  if (chosenChoice != null) return chosenChoice;

  if (choices.length == 0) {
    throw new Error(
      `Could not read the ${menuLabel(menu)} menu on this ChatGPT page.`,
    );
  }

  throw new Error(describeMissingChoice(menu, requested, choices));
}

function listedChoice(
  choices: string[],
  requested: string,
): string | undefined {
  const wanted = requested.trim().toLocaleLowerCase();

  for (const choice of choices) {
    if (choice.toLocaleLowerCase() == wanted) return choice;
  }

  return undefined;
}

function describeMissingChoice(
  menu: ComposerMenu,
  requested: string,
  choices: string[],
): string {
  const menuName = menuLabel(menu);
  const available = choices.join(", ");

  return `${requested} is not a ${menuName} on this page. Available ${menuName}s: ${available}.`;
}

function menuLabel(menu: ComposerMenu): string {
  if (menu == "model") return "model";

  return "reasoning level";
}

async function getMountedMenus(page: ChromeTab): Promise<ComposerMenus> {
  const snapshot = await page.evaluate(getMountedComposerChoices);
  const emptyMenus = { model: [], reasoning: [] };

  if (snapshot == null || typeof snapshot != "object") return emptyMenus;
  if (Array.isArray(snapshot)) return emptyMenus;
  if ("model" in snapshot == false) return emptyMenus;
  if ("reasoning" in snapshot == false) return emptyMenus;
  if (Array.isArray(snapshot.model) == false) return emptyMenus;
  if (Array.isArray(snapshot.reasoning) == false) return emptyMenus;

  return { model: snapshot.model, reasoning: snapshot.reasoning };
}

function getMountedComposerChoices(): ComposerMenus {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  // Menu labels collapse the same way: "GPT\n  5" becomes "GPT 5".
  const model: string[] = [];
  const reasoning: string[] = [];
  const modelNodes = Array.from(
    document.querySelectorAll(
      [
        '[data-model-picker-view] [role="menuitemradio"]',
        '[data-testid*="model-switcher"] [role="option"]',
        '[data-testid="composer-intelligence-picker-content"] [role="option"]',
      ].join(", "),
    ),
  );
  const reasoningNodes = Array.from(
    document.querySelectorAll(
      [
        '[role="radiogroup"] [role="radio"]',
        '[data-reasoning-slider] [role="option"]',
        '[data-testid*="reasoning"] [role="option"]',
        '[data-testid*="reasoning"] [role="radio"]',
      ].join(", "),
    ),
  );

  for (const modelNode of modelNodes) {
    const spacedModelName = modelNode.textContent ?? "";
    let modelName = "";
    let wasPreviousSpace = false;

    for (const character of spacedModelName) {
      const space = " \n\r\t\f\v\u00a0".includes(character);

      if (space) {
        wasPreviousSpace = modelName.length > 0;
        continue;
      }

      if (wasPreviousSpace) modelName += " ";

      wasPreviousSpace = false;
      modelName += character;
    }

    const isModelNameBlank = modelName.length == 0;

    if (isModelNameBlank) continue;
    if (model.includes(modelName)) continue;

    model.push(modelName);
  }

  for (const reasoningNode of reasoningNodes) {
    const spacedReasoningName = reasoningNode.textContent ?? "";
    let reasoningName = "";
    let wasPreviousSpace = false;

    for (const character of spacedReasoningName) {
      const space = " \n\r\t\f\v\u00a0".includes(character);

      if (space) {
        wasPreviousSpace = reasoningName.length > 0;
        continue;
      }

      if (wasPreviousSpace) reasoningName += " ";

      wasPreviousSpace = false;
      reasoningName += character;
    }

    const isReasoningNameBlank = reasoningName.length == 0;

    if (isReasoningNameBlank) continue;
    if (reasoning.includes(reasoningName)) continue;

    reasoning.push(reasoningName);
  }

  return { model, reasoning };
}
