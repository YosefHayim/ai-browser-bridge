// Reads the model names on the open Arena page and picks one.
// The names come from that page. A name that is not shown is refused.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const modelButton = 'button[aria-label="Model"]';

export async function chooseArenaModel(
  page: ChromeTab,
  requested: string,
): Promise<void> {
  const opened = await page.clickFirst([modelButton]);

  if (opened == false) {
    throw new Error("Could not open the Arena model list.");
  }

  await setTimeout(300);

  const names = await page.evaluate(readArenaModelNames);
  const choices = arrayOfNames(names);
  const match = listedArenaModel(choices, requested);

  if (choices.length == 0) {
    await page.clickFirst([modelButton]);

    throw new Error("Could not read the model list on this Arena page.");
  }

  if (match == null) {
    await page.clickFirst([modelButton]);

    throw new Error(formatMissingModel(requested, choices));
  }

  const clicked = await page.evaluate(clickArenaModel, match);

  if (clicked == false) {
    throw new Error(`Could not choose ${match} on this Arena page.`);
  }

  await closeArenaModelMenu(page);

  const deadline = Date.now() + 2_000;

  while (Date.now() < deadline) {
    const selected = await page.evaluate(readSelectedArenaModel);

    if (selected.toLocaleLowerCase() == match.toLocaleLowerCase()) return;

    const shown = await page.evaluate(readArenaModelButton);

    if (shown.toLocaleLowerCase() == match.toLocaleLowerCase()) return;

    await setTimeout(200);
  }

  throw new Error(`Could not see ${match} selected on this Arena page.`);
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
  const open = await page.evaluate(arenaModelMenuIsOpen);

  if (open != true) return;

  await page.clickFirst([modelButton]);
  await setTimeout(300);
}

function arenaModelMenuIsOpen(): boolean {
  const buttons = document.querySelectorAll('button[aria-label="Model"]');

  for (const button of buttons) {
    const box = button.getBoundingClientRect();

    if (box.width < 1 || box.height < 1) continue;
    if (button.getAttribute("data-state") == "open") return true;
    if (button.getAttribute("aria-expanded") == "true") return true;
  }

  return false;
}

function arrayOfNames(names: unknown): string[] {
  if (Array.isArray(names) == false) return [];

  const choices: string[] = [];

  for (const name of names) {
    if (typeof name != "string") continue;
    if (name.length == 0) continue;

    choices.push(name);
  }

  return choices;
}

function formatMissingModel(
  requested: string,
  choices: readonly string[],
): string {
  const available = choices.join(", ");

  return `${requested} is not a model on this page. Available models: ${available}.`;
}

function readArenaModelNames(): string[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const names: string[] = [];
  const options = document.querySelectorAll("[role='option']");
  var label = "";
  var previousWasSpace = false;

  for (const option of options) {
    const span = option.querySelector("span.font-mono");

    if (span == null) continue;

    const rawLabel = span.textContent ?? "";

    label = "";
    previousWasSpace = false;

    for (const character of rawLabel) {
      const space = " \n\r\t\f\v\u00a0".includes(character);

      if (space) {
        previousWasSpace = label.length > 0;
        continue;
      }

      if (previousWasSpace) label += " ";

      previousWasSpace = false;
      label += character;
    }

    if (label.length == 0) continue;
    if (names.includes(label)) continue;

    names.push(label);
  }

  return names;
}

function clickArenaModel(name: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const options = document.querySelectorAll("[role='option']");
  var label = "";
  var previousWasSpace = false;

  for (const option of options) {
    const span = option.querySelector("span.font-mono");

    if (span == null) continue;

    const rawLabel = span.textContent ?? "";

    label = "";
    previousWasSpace = false;

    for (const character of rawLabel) {
      const space = " \n\r\t\f\v\u00a0".includes(character);

      if (space) {
        previousWasSpace = label.length > 0;
        continue;
      }

      if (previousWasSpace) label += " ";

      previousWasSpace = false;
      label += character;
    }

    if (label != name) continue;
    if (option instanceof HTMLElement == false) continue;

    option.click();

    return true;
  }

  return false;
}

function readSelectedArenaModel(): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const options = document.querySelectorAll("[role='option']");
  var label = "";
  var previousWasSpace = false;

  for (const option of options) {
    if (option.getAttribute("aria-selected") != "true") continue;

    const span = option.querySelector("span.font-mono");

    if (span == null) continue;

    const rawLabel = span.textContent ?? "";

    label = "";
    previousWasSpace = false;

    for (const character of rawLabel) {
      const space = " \n\r\t\f\v\u00a0".includes(character);

      if (space) {
        previousWasSpace = label.length > 0;
        continue;
      }

      if (previousWasSpace) label += " ";

      previousWasSpace = false;
      label += character;
    }

    return label;
  }

  return "";
}

function readArenaModelButton(): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const button = document.querySelector('button[aria-label="Model"]');

  if (button == null) return "";

  const span = button.querySelector("span.truncate");
  const source = span ?? button;
  const rawLabel = source.textContent ?? "";
  var label = "";
  var previousWasSpace = false;

  for (const character of rawLabel) {
    const space = " \n\r\t\f\v\u00a0".includes(character);

    if (space) {
      previousWasSpace = label.length > 0;
      continue;
    }

    if (previousWasSpace) label += " ";

    previousWasSpace = false;
    label += character;
  }

  return label;
}
