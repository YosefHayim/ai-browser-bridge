// Reads the model names on the open Arena page and picks one.
// The names come from that page. A name that is not shown is refused.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  chooseListedModel,
  type ListedChoiceMenu,
} from "@/providers/browser-chat.ts";

export const arenaModelMenu: ListedChoiceMenu = {
  selectedSelector: 'button[aria-label="Model"]',
  openSelectors: ['button[aria-label="Model"]'],
  getNames: function getArenaModelNames(): string[] {
    // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
    // Keep every helper inline so no nested named function is rewritten during bundling.
    const names: string[] = [];
    const modelChoices = document.querySelectorAll("[role='option']");
    var modelName = "";
    var wasPreviousSpace = false;

    for (const option of modelChoices) {
      const span = option.querySelector("span.font-mono");

      if (span == null) continue;

      const spacedModelName = span.textContent ?? "";

      modelName = "";
      wasPreviousSpace = false;

      for (const character of spacedModelName) {
        const isSpace = " \n\r\t\f\v\u00a0".includes(character);

        if (isSpace) {
          wasPreviousSpace = modelName.length > 0;
          continue;
        }

        if (wasPreviousSpace) modelName += " ";

        wasPreviousSpace = false;
        modelName += character;
      }

      const isModelNameBlank = modelName.length == 0;

      if (isModelNameBlank) continue;
      if (names.includes(modelName)) continue;

      names.push(modelName);
    }

    return names;
  },
  clickName: function clickArenaModel(wantedModelName: string): boolean {
    // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
    // Keep every helper inline so no nested named function is rewritten during bundling.
    const modelChoices = document.querySelectorAll("[role='option']");
    var modelName = "";
    var wasPreviousSpace = false;

    for (const option of modelChoices) {
      const span = option.querySelector("span.font-mono");

      if (span == null) continue;

      const spacedModelName = span.textContent ?? "";

      modelName = "";
      wasPreviousSpace = false;

      for (const character of spacedModelName) {
        const isSpace = " \n\r\t\f\v\u00a0".includes(character);

        if (isSpace) {
          wasPreviousSpace = modelName.length > 0;
          continue;
        }

        if (wasPreviousSpace) modelName += " ";

        wasPreviousSpace = false;
        modelName += character;
      }

      if (modelName != wantedModelName) continue;
      if (option instanceof HTMLElement == false) continue;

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
  await chooseListedModel(page, arenaModelMenu, "Arena", requested);
}
