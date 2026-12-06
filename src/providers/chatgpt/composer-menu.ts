// Reads the model and reasoning choices on the open ChatGPT page and picks one.
// The names come from that page. A name that is not shown is refused.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  confirmListedModel,
  getListedModelNames,
  pickListedMenuName,
} from "@/providers/chat/browser-chat.ts";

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
  var chosenChoice = pickListedMenuName(choices, choiceName);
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

  if (menu == "model") {
    await confirmListedModel(
      page,
      modelSwitcherButton,
      chosenChoice,
      "ChatGPT",
    );
  }
}

export function requireComposerChoice(
  menu: ComposerMenu,
  requested: string,
  choices: string[],
): string {
  const chosenChoice = pickListedMenuName(choices, requested);

  if (chosenChoice != null) return chosenChoice;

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
  if (menu == "model") return "model";

  return "reasoning level";
}

async function getMountedMenus(page: ChromeTab): Promise<ComposerMenus> {
  const model = await page.evaluate(getListedModelNames, modelChoiceSelector);
  const reasoning = await page.evaluate(
    getListedModelNames,
    reasoningChoiceSelector,
  );

  return { model, reasoning };
}
