// Reads the model names on the open Arena page and picks one.
// The names come from that page. A name that is not shown is refused.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  chooseListedModel,
  type ListedChoiceMenu,
  type ListedModelClick,
} from "@/providers/shared-page/browser-chat.ts";

// The picker loses aria-label="Model" when no model is picked, so match its stable marker.
const ARENA_MODEL_PICKER_SELECTOR = 'button[data-perf-target="model_picker"]';
const PICKER_POLL_MILLISECONDS = 200;

export const arenaModelMenu: ListedChoiceMenu = {
  selectedSelector: ARENA_MODEL_PICKER_SELECTOR,
  openSelectors: [ARENA_MODEL_PICKER_SELECTOR],
  choiceSelector: "[role='option']",
  getNames: function getArenaModelNames(choiceSelector: string): string[] {
    // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
    // Keep every helper inline so no nested named function is rewritten during bundling.
    const names: string[] = [];
    const modelChoices = document.querySelectorAll(choiceSelector);
    let modelName = "";
    let wasPreviousSpace = false;

    for (const option of modelChoices) {
      const span = option.querySelector("span.font-mono");

      if (span == null) {
        continue;
      }

      const spacedModelName = span.textContent ?? "";

      modelName = "";
      wasPreviousSpace = false;

      for (const character of spacedModelName) {
        const isSpace = " \n\r\t\f\v\u00a0".includes(character);

        if (isSpace) {
          wasPreviousSpace = modelName.length > 0;
          continue;
        }

        if (wasPreviousSpace) {
          modelName += " ";
        }

        wasPreviousSpace = false;
        modelName += character;
      }

      const isModelNameBlank = modelName.length == 0;

      if (isModelNameBlank) {
        continue;
      }

      if (names.includes(modelName)) {
        continue;
      }

      names.push(modelName);
    }

    return names;
  },
  clickName: function clickArenaModel(listedClick: ListedModelClick): boolean {
    // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
    // Keep every helper inline so no nested named function is rewritten during bundling.
    const modelChoices = document.querySelectorAll(listedClick.choiceSelector);
    let modelName = "";
    let wasPreviousSpace = false;

    for (const option of modelChoices) {
      const span = option.querySelector("span.font-mono");

      if (span == null) {
        continue;
      }

      const spacedModelName = span.textContent ?? "";

      modelName = "";
      wasPreviousSpace = false;

      for (const character of spacedModelName) {
        const isSpace = " \n\r\t\f\v\u00a0".includes(character);

        if (isSpace) {
          wasPreviousSpace = modelName.length > 0;
          continue;
        }

        if (wasPreviousSpace) {
          modelName += " ";
        }

        wasPreviousSpace = false;
        modelName += character;
      }

      if (modelName != listedClick.choiceName) {
        continue;
      }

      if (option instanceof HTMLElement == false) {
        continue;
      }

      option.click();

      return true;
    }

    return false;
  },
};

export async function chooseArenaModel(
  page: ChromeTab,
  requested: string,
): Promise<void> {
  // Arena keeps up to 2 models side by side. Clicking a model while another is
  // picked adds a second pick, so clear the picks before choosing one model.
  await clearArenaModelPicks(page);
  await chooseListedModel(page, arenaModelMenu, "Arena", requested);
}

async function clearArenaModelPicks(page: ChromeTab): Promise<void> {
  const opened = await page.clickFirst([ARENA_MODEL_PICKER_SELECTOR]);

  if (opened == false) {
    throw new Error("Could not open the Arena model list.");
  }

  // The list paints after the click, and a click during page start can be lost.
  const openDeadline = Date.now() + 3_000;
  let shownChoiceCount = await page.count(arenaModelMenu.choiceSelector);

  while (shownChoiceCount == 0 && Date.now() < openDeadline) {
    await setTimeout(PICKER_POLL_MILLISECONDS);
    shownChoiceCount = await page.count(arenaModelMenu.choiceSelector);
  }

  const isListShown = shownChoiceCount > 0;

  if (isListShown == false) {
    throw new Error("Could not open the Arena model list.");
  }

  await page.evaluate(clickDeselectAllModels);
  await page.pressEscape();

  // The next step opens the list again, so wait until this one is gone.
  const closeDeadline = Date.now() + 2_000;
  shownChoiceCount = await page.count(arenaModelMenu.choiceSelector);

  while (shownChoiceCount > 0 && Date.now() < closeDeadline) {
    await setTimeout(PICKER_POLL_MILLISECONDS);
    shownChoiceCount = await page.count(arenaModelMenu.choiceSelector);
  }
}

function clickDeselectAllModels(): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const pickerParts = document.querySelectorAll('[role="dialog"] *');

  for (const pickerPart of pickerParts) {
    const hasChildParts = pickerPart.children.length > 0;

    if (hasChildParts) {
      continue;
    }

    const partWords = (pickerPart.textContent ?? "").trim();

    if (partWords != "Deselect all") {
      continue;
    }

    let deselectControl: HTMLElement | null = pickerPart.closest("button");

    if (deselectControl == null && pickerPart instanceof HTMLElement) {
      deselectControl = pickerPart;
    }

    if (deselectControl == null) {
      continue;
    }

    deselectControl.click();

    return true;
  }

  return false;
}
