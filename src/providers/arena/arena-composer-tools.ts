// Sets the Arena modality before the prompt is sent.
// Web Search and Image are separate modalities, so one ask uses one of them.
// The model is chosen earlier, by the shared model list. The address picks
// the mode (Direct, Compare, or Agent); the Mode menu only switches to Agent.

import { extname } from "node:path";
import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { AskTools } from "@/chat/ask-chatgpt.ts";

const modalityButton = 'button[aria-label^="Modality"]';
const imageExtensions = [".png", ".jpg", ".jpeg", ".webp"];

export async function prepareArenaComposer(
  page: ChromeTab,
  tools: AskTools | undefined,
): Promise<void> {
  const filePaths = tools?.filePaths;

  if (filePaths != null) {
    for (const filePath of filePaths) {
      requireArenaImageFile(filePath);
    }
  }

  const modality = pickArenaModality(tools);

  await chooseArenaModality(page, modality);
}

function pickArenaModality(tools: AskTools | undefined): string {
  if (tools == null) {
    return "Text";
  }

  if (tools.search && tools.image) {
    throw new Error("Arena ask takes --search or --image, not both.");
  }

  const isSearchOn = tools.search;
  const isImageOn = tools.image;

  if (isSearchOn) {
    return "Web Search";
  }

  if (isImageOn) {
    return "Image";
  }

  return "Text";
}

function requireArenaImageFile(filePath: string): void {
  const extension = extname(filePath).toLowerCase();

  if (imageExtensions.includes(extension)) {
    return;
  }

  throw new Error("Arena file control accepts a png, jpg, or webp image.");
}

async function chooseArenaModality(
  page: ChromeTab,
  modality: string,
): Promise<void> {
  const current = await page.evaluate(getArenaModality);

  if (current == modality) {
    return;
  }

  const opened = await page.clickFirst([modalityButton]);

  if (opened == false) {
    const mode = await page.evaluate(getArenaMode);

    // Agent has no Text, Image, or Web Search switch.
    if (mode == "Agent" && modality == "Text") {
      return;
    }

    throw new Error(
      'Could not find the Arena Modality button (aria-label "Modality: ...").',
    );
  }

  const choiceDeadline = Date.now() + 2_000;
  let clicked = false;

  while (Date.now() < choiceDeadline) {
    clicked = await page.evaluate(clickArenaModality, modality);

    if (clicked == true) {
      break;
    }

    await setTimeout(200);
  }

  if (clicked == false) {
    throw new Error(`Could not choose ${modality} on this Arena page.`);
  }

  const deadline = Date.now() + 2_000;

  while (Date.now() < deadline) {
    const currentModality = await page.evaluate(getArenaModality);

    if (currentModality == modality) {
      return;
    }

    await setTimeout(200);
  }

  throw new Error(`Could not see ${modality} turned on for Arena.`);
}

function getArenaMode(): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const button = document.querySelector('button[aria-label="Mode"]');

  if (button == null) {
    return "";
  }

  const spacedModeName = button.textContent ?? "";
  let modeName = "";
  let wasPreviousSpace = false;

  for (const character of spacedModeName) {
    const isSpace = " \n\r\t\f\v\u00a0".includes(character);

    if (isSpace) {
      wasPreviousSpace = modeName.length > 0;
      continue;
    }

    if (wasPreviousSpace) {
      modeName += " ";
    }

    wasPreviousSpace = false;
    modeName += character;
  }

  return modeName;
}

function getArenaModality(): string {
  const button = document.querySelector('button[aria-label^="Modality"]');

  if (button == null) {
    return "";
  }

  const modalityLabel = button.getAttribute("aria-label") ?? "";
  const prefix = "Modality: ";

  if (modalityLabel.startsWith(prefix) == false) {
    return "";
  }

  return modalityLabel.slice(prefix.length);
}

function clickArenaModality(modalityName: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const buttons = document.querySelectorAll("[role='dialog'] button");
  let choiceName = "";
  let wasPreviousSpace = false;

  for (const button of buttons) {
    const title = button.querySelector("p");
    const spacedChoiceName = title?.textContent ?? "";

    choiceName = "";
    wasPreviousSpace = false;

    for (const character of spacedChoiceName) {
      const isSpace = " \n\r\t\f\v\u00a0".includes(character);

      if (isSpace) {
        wasPreviousSpace = choiceName.length > 0;
        continue;
      }

      if (wasPreviousSpace) {
        choiceName += " ";
      }

      wasPreviousSpace = false;
      choiceName += character;
    }

    if (choiceName != modalityName) {
      continue;
    }

    if (button instanceof HTMLElement == false) {
      continue;
    }

    button.click();

    return true;
  }

  return false;
}
