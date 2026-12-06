// Reads the model names on the open Arena page and picks one.
// The names come from that page. A name that is not shown is refused.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const MODEL_BUTTON = 'button[aria-label="Model"]';

export async function chooseArenaModel(
  page: ChromeTab,
  requested: string,
): Promise<void> {
  const opened = await page.clickFirst([MODEL_BUTTON]);

  if (opened == false) {
    throw new Error("Could not open the Arena model list.");
  }

  await setTimeout(300);

  const names = await page.evaluate(getArenaModelNames);
  const choices = pickModelNames(names);
  const chosenName = listedArenaModel(choices, requested);

  const isChoiceListEmpty = choices.length == 0;

  if (isChoiceListEmpty) {
    await page.clickFirst([MODEL_BUTTON]);

    throw new Error("Could not read the model list on this Arena page.");
  }

  if (chosenName == null) {
    await page.clickFirst([MODEL_BUTTON]);

    throw new Error(describeMissingModel(requested, choices));
  }

  const clicked = await page.evaluate(clickArenaModel, chosenName);

  if (clicked == false) {
    throw new Error(`Could not choose ${chosenName} on this Arena page.`);
  }

  await closeArenaModelMenu(page);

  const deadline = Date.now() + 2_000;

  while (Date.now() < deadline) {
    const selected = await page.evaluate(getSelectedArenaModel);

    if (selected.toLocaleLowerCase() == chosenName.toLocaleLowerCase()) return;

    const currentModelName = await page.evaluate(getArenaModelButton);

    if (currentModelName.toLocaleLowerCase() == chosenName.toLocaleLowerCase())
      return;

    await setTimeout(200);
  }

  throw new Error(`Could not see ${chosenName} selected on this Arena page.`);
}

export function listedArenaModel(
  choices: readonly string[],
  requested: string,
): string | undefined {
  const wanted = requested.trim().toLocaleLowerCase();

  for (const choice of choices) {
    if (choice.toLocaleLowerCase() == wanted) return choice;
  }

  return undefined;
}

async function closeArenaModelMenu(page: ChromeTab): Promise<void> {
  const open = await page.evaluate(isArenaModelMenuOpen);

  if (open != true) return;

  await page.clickFirst([MODEL_BUTTON]);
  await setTimeout(300);
}

function isArenaModelMenuOpen(): boolean {
  const buttons = document.querySelectorAll('button[aria-label="Model"]');

  for (const button of buttons) {
    const buttonBounds = button.getBoundingClientRect();

    const isBoxHidden = buttonBounds.width < 1 || buttonBounds.height < 1;

    if (isBoxHidden) continue;
    if (button.getAttribute("data-state") == "open") return true;
    if (button.getAttribute("aria-expanded") == "true") return true;
  }

  return false;
}

function pickModelNames(names: unknown): string[] {
  if (Array.isArray(names) == false) return [];

  const choices: string[] = [];

  for (const modelName of names) {
    if (typeof modelName != "string") continue;
    const isModelNameBlank = modelName.length == 0;

    if (isModelNameBlank) continue;

    choices.push(modelName);
  }

  return choices;
}

function describeMissingModel(
  requested: string,
  choices: readonly string[],
): string {
  const available = choices.join(", ");

  return `${requested} is not a model on this page. Available models: ${available}.`;
}

function getArenaModelNames(): string[] {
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
}

function clickArenaModel(wantedModelName: string): boolean {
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
}

function getSelectedArenaModel(): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const modelChoices = document.querySelectorAll("[role='option']");
  var modelName = "";
  var wasPreviousSpace = false;

  for (const option of modelChoices) {
    if (option.getAttribute("aria-selected") != "true") continue;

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

    return modelName;
  }

  return "";
}

function getArenaModelButton(): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const button = document.querySelector('button[aria-label="Model"]');

  if (button == null) return "";

  const span = button.querySelector("span.truncate");
  const labelNode = span ?? button;
  const spacedModelName = labelNode.textContent ?? "";
  var modelName = "";
  var wasPreviousSpace = false;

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

  return modelName;
}
