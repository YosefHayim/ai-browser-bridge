// A menu of models or levels on a chat page: open it, read its names, click one,
// and confirm that the page shows the choice.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { collapsePageWords } from "@/providers/shared-page/page-text.ts";

export interface ListedModelClick {
  choiceSelector: string;
  choiceName: string;
}

export interface ListedChoiceMenu {
  openSelectors: readonly string[];
  selectedSelector?: string;
  choiceSelector: string;
  // The row that opens the rest of the choices, such as "More models".
  moreChoicesRow?: string;
  getNames: (choiceSelector: string) => string[];
  clickName: (listedClick: ListedModelClick) => boolean;
}

const MODEL_LIST_PAUSE_MILLISECONDS = 300;
// A site's getNames adds this to a choice the account cannot use, such as a
// Gemini mode behind an upgrade. Its page functions repeat the words, because
// Playwright runs them in the page, where this file is not loaded.
const LOCKED_CHOICE_SUFFIX = " (locked)";

// Playwright serializes this function into the page, where tsx's __name helper is unavailable.
// Keep every helper inline so no nested named function is rewritten during bundling.
export function getListedModelNames(choiceSelector: string): string[] {
  const names: string[] = [];
  const choiceNodes = document.querySelectorAll(choiceSelector);
  let shownName = "";
  let wasPreviousSpace = false;
  let choiceWords = "";
  let childWords = "";

  for (const choiceNode of choiceNodes) {
    choiceWords = choiceNode.textContent ?? "";
    const nameChildren = choiceNode.children;

    // The description sits in a later child and has no space before it.
    // "GPT-5.6" + "Leaving on December 23" would otherwise become one name.
    if (nameChildren != null && nameChildren.length > 1) {
      const nameChild = nameChildren[0];

      childWords = "";

      if (nameChild != null) {
        childWords = nameChild.textContent ?? "";
      }

      const isChildBlank = childWords.trim().length == 0;

      if (isChildBlank == false) {
        choiceWords = childWords;
      }
    }

    shownName = "";
    wasPreviousSpace = false;

    for (const character of choiceWords) {
      const isSpace = " \n\r\t\f\v\u00a0".includes(character);

      if (isSpace) {
        wasPreviousSpace = shownName.length > 0;
        continue;
      }

      if (wasPreviousSpace) {
        shownName += " ";
      }

      wasPreviousSpace = false;
      shownName += character;
    }

    // "Fable 5.2For your toughest challenges" keeps the name and drops the description.
    // The description starts where a capital and a small letter follow a small letter or digit with no space between.
    // It must be at least 10 characters long.
    for (let index = 1; index <= shownName.length - 10; index += 1) {
      const before = shownName[index - 1] ?? "";
      const capital = shownName[index] ?? "";
      const after = shownName[index + 1] ?? "";
      const isNameEnd =
        (before >= "a" && before <= "z") || (before >= "0" && before <= "9");
      const isDescriptionStart =
        capital >= "A" && capital <= "Z" && after >= "a" && after <= "z";

      if (isNameEnd && isDescriptionStart) {
        shownName = shownName.slice(0, index);
        break;
      }
    }

    const isShownNameBlank = shownName.length == 0;

    if (isShownNameBlank) {
      continue;
    }

    if (names.includes(shownName)) {
      continue;
    }

    names.push(shownName);
  }

  return names;
}

// Playwright serializes this function into the page, where tsx's __name helper is unavailable.
// Keep every helper inline so no nested named function is rewritten during bundling.
export function clickListedModel(listedClick: ListedModelClick): boolean {
  const choiceNodes = document.querySelectorAll(listedClick.choiceSelector);
  let shownName = "";
  let wasPreviousSpace = false;
  let choiceWords = "";
  let childWords = "";

  for (const choiceNode of choiceNodes) {
    choiceWords = choiceNode.textContent ?? "";
    const nameChildren = choiceNode.children;

    // The description sits in a later child and has no space before it.
    if (nameChildren != null && nameChildren.length > 1) {
      const nameChild = nameChildren[0];

      childWords = "";

      if (nameChild != null) {
        childWords = nameChild.textContent ?? "";
      }

      const isChildBlank = childWords.trim().length == 0;

      if (isChildBlank == false) {
        choiceWords = childWords;
      }
    }

    shownName = "";
    wasPreviousSpace = false;

    for (const character of choiceWords) {
      const isSpace = " \n\r\t\f\v\u00a0".includes(character);

      if (isSpace) {
        wasPreviousSpace = shownName.length > 0;
        continue;
      }

      if (wasPreviousSpace) {
        shownName += " ";
      }

      wasPreviousSpace = false;
      shownName += character;
    }

    // "GPT-6 LunaBest for everyday use" keeps the name and drops the description.
    // The description starts where a capital and a small letter follow a small letter or digit with no space between.
    // It must be at least 10 characters long.
    for (let index = 1; index <= shownName.length - 10; index += 1) {
      const before = shownName[index - 1] ?? "";
      const capital = shownName[index] ?? "";
      const after = shownName[index + 1] ?? "";
      const isNameEnd =
        (before >= "a" && before <= "z") || (before >= "0" && before <= "9");
      const isDescriptionStart =
        capital >= "A" && capital <= "Z" && after >= "a" && after <= "z";

      if (isNameEnd && isDescriptionStart) {
        shownName = shownName.slice(0, index);
        break;
      }
    }

    if (shownName != listedClick.choiceName) {
      continue;
    }

    if (choiceNode instanceof HTMLElement == false) {
      continue;
    }

    choiceNode.click();

    return true;
  }

  return false;
}

export async function chooseListedModel(
  page: ChromeTab,
  menu: ListedChoiceMenu,
  label: string,
  choiceName: string,
): Promise<void> {
  const openDeadline = Date.now() + 3_000;
  let opened = false;

  while (Date.now() < openDeadline) {
    opened = await page.clickFirst(menu.openSelectors);

    if (opened) {
      break;
    }

    await setTimeout(MODEL_LIST_PAUSE_MILLISECONDS);
  }

  if (opened == false) {
    throw new Error(`Could not open the ${label} model list.`);
  }

  let choices = await waitForListedName(page, menu, choiceName);
  let chosenName = pickListedMenuName(choices, choiceName);
  let lockedName = pickLockedMenuName(choices, choiceName);
  const isNameMissing = chosenName == null && lockedName == null;

  if (isNameMissing && menu.moreChoicesRow != null) {
    await page.clickText(menu.moreChoicesRow);

    choices = await waitForListedName(page, menu, choiceName);
    chosenName = pickListedMenuName(choices, choiceName);
    lockedName = pickLockedMenuName(choices, choiceName);
  }

  const isChoiceListEmpty = choices.length == 0;

  if (isChoiceListEmpty) {
    throw new Error(`Could not read the model list on this ${label} page.`);
  }

  const available = choices.join(", ");
  let isLockedChoice = lockedName != null;

  if (chosenName != null && chosenName.endsWith(LOCKED_CHOICE_SUFFIX)) {
    isLockedChoice = true;
  }

  // Clicking a locked choice opens an upgrade offer instead of switching.
  if (isLockedChoice) {
    await page.clickFirst(menu.openSelectors);

    const lockedChoice = lockedName ?? chosenName ?? choiceName;
    const lockedChoiceTitle = lockedChoice.slice(
      0,
      -LOCKED_CHOICE_SUFFIX.length,
    );

    throw new Error(
      `${lockedChoiceTitle} is locked on this ${label} account. Pick a choice without "(locked)". Available models: ${available}.`,
    );
  }

  if (chosenName == null) {
    await page.clickFirst(menu.openSelectors);

    throw new Error(
      `Could not choose ${choiceName} on this ${label} page. Available models: ${available}.`,
    );
  }

  const clicked = await page.evaluate(menu.clickName, {
    choiceSelector: menu.choiceSelector,
    choiceName: chosenName,
  });

  if (clicked == false) {
    // An open menu would catch the prompt the next step types.
    await page.clickFirst(menu.openSelectors);

    throw new Error(`Could not choose ${chosenName} on this ${label} page.`);
  }

  const selectedSelector = menu.selectedSelector;

  if (selectedSelector == null || selectedSelector.length == 0) {
    return;
  }

  await confirmListedModel(
    page,
    selectedSelector,
    chosenName,
    label,
    menu.choiceSelector,
  );
}

// The menu paints after the click, and Gemini adds its other rows a moment
// after the first one. Read until the asked name shows, or the wait ends.
async function waitForListedName(
  page: ChromeTab,
  menu: ListedChoiceMenu,
  choiceName: string,
): Promise<string[]> {
  const deadline = Date.now() + 2_000;

  while (true) {
    const names = await page.evaluate(menu.getNames, menu.choiceSelector);
    const choices = pickMenuNames(names);
    const isAskedNameShown =
      pickListedMenuName(choices, choiceName) != null ||
      pickLockedMenuName(choices, choiceName) != null;

    if (isAskedNameShown || Date.now() >= deadline) {
      return choices;
    }

    await setTimeout(MODEL_LIST_PAUSE_MILLISECONDS);
  }
}

function pickLockedMenuName(choices: readonly string[], choiceName: string) {
  const lockedChoiceName = `${choiceName.trim()}${LOCKED_CHOICE_SUFFIX}`;

  return pickListedMenuName(choices, lockedChoiceName);
}

const MODEL_CONFIRM_WAIT_MILLISECONDS = 2_000;
const MODEL_CONFIRM_POLL_MILLISECONDS = 200;

export async function confirmListedModel(
  page: ChromeTab,
  selectedSelector: string,
  chosenName: string,
  label: string,
  choiceSelector?: string,
): Promise<void> {
  const deadline = Date.now() + MODEL_CONFIRM_WAIT_MILLISECONDS;

  while (true) {
    const shown = await page.evaluate(getControlLabel, selectedSelector);
    const showsChosenName = labelShowsChoice(shown, chosenName);

    if (showsChosenName) {
      return;
    }

    if (choiceSelector != null && choiceSelector.length > 0) {
      const checked = await page.evaluate(isCheckedListedChoice, {
        choiceSelector,
        choiceName: chosenName,
      });

      if (checked == true) {
        return;
      }
    }

    if (Date.now() >= deadline) {
      throw new Error(`Could not confirm ${chosenName} on this ${label} page.`);
    }

    await setTimeout(MODEL_CONFIRM_POLL_MILLISECONDS);
  }
}

function labelShowsChoice(shown: unknown, chosenName: string): boolean {
  if (typeof shown != "string") {
    return false;
  }

  const label = collapsePageWords(shown).toLocaleLowerCase();
  const wanted = chosenName.toLocaleLowerCase();
  const isLabelBlank = label.length == 0;

  if (isLabelBlank) {
    return false;
  }

  if (label.includes(wanted)) {
    return true;
  }

  // The button can show a shorter name than the menu, such as "6 Luna".
  const isLabelLongEnough = label.length >= 3;

  if (isLabelLongEnough && wanted.includes(label)) {
    return true;
  }

  return false;
}

function getControlLabel(selector: string): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const control = document.querySelector(selector);

  if (control == null) {
    return "";
  }

  return control.textContent ?? "";
}

function isCheckedListedChoice(listedClick: ListedModelClick): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const choiceNodes = document.querySelectorAll(listedClick.choiceSelector);
  let shownName = "";
  let wasPreviousSpace = false;
  let choiceWords = "";
  let childWords = "";

  for (const choiceNode of choiceNodes) {
    choiceWords = choiceNode.textContent ?? "";
    const nameChildren = choiceNode.children;

    if (nameChildren != null && nameChildren.length > 1) {
      const nameChild = nameChildren[0];

      childWords = "";

      if (nameChild != null) {
        childWords = nameChild.textContent ?? "";
      }

      const isChildBlank = childWords.trim().length == 0;

      if (isChildBlank == false) {
        choiceWords = childWords;
      }
    }

    shownName = "";
    wasPreviousSpace = false;

    for (const character of choiceWords) {
      const isSpace = " \n\r\t\f\v\u00a0".includes(character);

      if (isSpace) {
        wasPreviousSpace = shownName.length > 0;
        continue;
      }

      if (wasPreviousSpace) {
        shownName += " ";
      }

      wasPreviousSpace = false;
      shownName += character;
    }

    // "GPT-5.6Leaving on December 23" keeps the name and drops the description.
    // The description starts where a capital and a small letter follow a small letter or digit with no space between.
    // It must be at least 10 characters long.
    for (let index = 1; index <= shownName.length - 10; index += 1) {
      const before = shownName[index - 1] ?? "";
      const capital = shownName[index] ?? "";
      const after = shownName[index + 1] ?? "";
      const isNameEnd =
        (before >= "a" && before <= "z") || (before >= "0" && before <= "9");
      const isDescriptionStart =
        capital >= "A" && capital <= "Z" && after >= "a" && after <= "z";

      if (isNameEnd && isDescriptionStart) {
        shownName = shownName.slice(0, index);
        break;
      }
    }

    if (shownName != listedClick.choiceName) {
      continue;
    }

    const checked = choiceNode.getAttribute("aria-checked");
    const selected = choiceNode.getAttribute("aria-selected");
    const checkedMark = choiceNode.getAttribute("data-state");

    if (checked == "true") {
      return true;
    }

    if (selected == "true") {
      return true;
    }

    if (checkedMark == "checked") {
      return true;
    }
  }

  return false;
}

export function pickListedMenuName(
  choices: readonly string[],
  requested: string,
): string | undefined {
  const wanted = requested.trim().toLocaleLowerCase();

  for (const choice of choices) {
    if (choice.toLocaleLowerCase() == wanted) {
      return choice;
    }
  }

  // "Sonnet" means "Sonnet 5.5" when the page shows no other Sonnet.
  const choicesStartingWithName = choices.filter(
    function isNamedByShortName(choice) {
      return choice.toLocaleLowerCase().startsWith(`${wanted} `);
    },
  );
  const isOneChoiceNamed = choicesStartingWithName.length == 1;

  if (isOneChoiceNamed) {
    return choicesStartingWithName[0];
  }

  return undefined;
}

// Claude's model menu also holds rows that open other menus.
const NON_MODEL_MENU_ROWS = ["Effort", "More models"];

export function pickMenuNames(names: unknown): string[] {
  if (Array.isArray(names) == false) {
    return [];
  }

  const choices: string[] = [];

  for (const modelName of names) {
    if (typeof modelName != "string") {
      continue;
    }

    const isModelNameBlank = modelName.length == 0;

    if (isModelNameBlank) {
      continue;
    }

    if (NON_MODEL_MENU_ROWS.includes(modelName)) {
      continue;
    }

    choices.push(modelName);
  }

  return choices;
}
