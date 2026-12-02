// Reads the model and reasoning choices on the open ChatGPT page and picks one.
// The names come from that page. A name that is not shown is refused.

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

export async function readComposerMenu(
  page: ChromeTab,
  menu: ComposerMenu,
): Promise<string[]> {
  var menus = await readMountedMenus(page);
  var choices = menus[menu];

  if (choices.length > 0) return choices;

  await page.clickFirst(pickerTriggers);

  menus = await readMountedMenus(page);
  choices = menus[menu];

  return choices;
}

export async function chooseComposerOption(
  page: ChromeTab,
  menu: ComposerMenu,
  name: string,
): Promise<void> {
  var menus = await readMountedMenus(page);
  var choices = menus[menu];
  var match = listedChoice(choices, name);
  var didClick = false;

  if (match == null) {
    await page.clickFirst(pickerTriggers);

    menus = await readMountedMenus(page);
    choices = menus[menu];
    match = requireComposerChoice(menu, name, choices);
  }

  didClick = await page.clickLabel(match);

  if (didClick == false) {
    await page.clickFirst(pickerTriggers);
    didClick = await page.clickLabel(match);
  }

  if (didClick == false) {
    throw new Error(`Could not choose ${match} on this ChatGPT page.`);
  }
}

export function requireComposerChoice(
  menu: ComposerMenu,
  requested: string,
  choices: string[],
): string {
  const match = listedChoice(choices, requested);

  if (match != null) return match;

  if (choices.length == 0) {
    throw new Error(
      `Could not read the ${menuLabel(menu)} menu on this ChatGPT page.`,
    );
  }

  throw new Error(formatMissingChoice(menu, requested, choices));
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

function formatMissingChoice(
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

async function readMountedMenus(page: ChromeTab): Promise<ComposerMenus> {
  const snapshot = await page.evaluate(readMountedComposerChoices);
  const emptyMenus = { model: [], reasoning: [] };

  if (snapshot == null || typeof snapshot != "object") return emptyMenus;
  if (Array.isArray(snapshot)) return emptyMenus;
  if ("model" in snapshot == false) return emptyMenus;
  if ("reasoning" in snapshot == false) return emptyMenus;
  if (Array.isArray(snapshot.model) == false) return emptyMenus;
  if (Array.isArray(snapshot.reasoning) == false) return emptyMenus;

  return { model: snapshot.model, reasoning: snapshot.reasoning };
}

function readMountedComposerChoices(): ComposerMenus {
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

  for (const node of modelNodes) {
    const spacedModelName = node.textContent ?? "";
    let modelName = "";
    let previousWasSpace = false;

    for (const character of spacedModelName) {
      const space = " \n\r\t\f\v\u00a0".includes(character);

      if (space) {
        previousWasSpace = modelName.length > 0;
        continue;
      }

      if (previousWasSpace) modelName += " ";

      previousWasSpace = false;
      modelName += character;
    }

    if (modelName.length == 0) continue;
    if (model.includes(modelName)) continue;

    model.push(modelName);
  }

  for (const node of reasoningNodes) {
    const spacedReasoningName = node.textContent ?? "";
    let reasoningName = "";
    let previousWasSpace = false;

    for (const character of spacedReasoningName) {
      const space = " \n\r\t\f\v\u00a0".includes(character);

      if (space) {
        previousWasSpace = reasoningName.length > 0;
        continue;
      }

      if (previousWasSpace) reasoningName += " ";

      previousWasSpace = false;
      reasoningName += character;
    }

    if (reasoningName.length == 0) continue;
    if (reasoning.includes(reasoningName)) continue;

    reasoning.push(reasoningName);
  }

  return { model, reasoning };
}
