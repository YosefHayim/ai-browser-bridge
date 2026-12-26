// Turns on one Duck.ai tool before the prompt is sent.
// Web Search and Create Image are separate choices in the Tools menu.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { AskTools } from "@/chat/ask-chatgpt.ts";

const toolsButton = '[data-testid="duckai-tools-button"]';

export async function chooseDuckTools(
  page: ChromeTab,
  tools: AskTools,
): Promise<void> {
  if (tools.search && tools.image) {
    throw new Error("Duck.ai ask takes --search or --image, not both.");
  }

  const isSearchOn = tools.search;
  const isImageOn = tools.image;

  if (isSearchOn) {
    await chooseDuckTool(page, "Web Search");
  }

  if (isImageOn) {
    await chooseDuckTool(page, "Create Image");
  }
}

async function chooseDuckTool(
  page: ChromeTab,
  toolName: string,
): Promise<void> {
  const already = await page.evaluate(getDuckToolChip, toolName);

  if (already == "on") {
    return;
  }

  const opened = await page.clickFirst([toolsButton]);

  if (opened == false) {
    throw new Error("Could not open Duck.ai tools.");
  }

  await setTimeout(300);

  const clicked = await page.evaluate(clickDuckTool, toolName);

  if (clicked == false) {
    throw new Error(`Could not choose ${toolName} on this Duck.ai page.`);
  }

  const deadline = Date.now() + 2_000;

  while (Date.now() < deadline) {
    const duckToolChip = await page.evaluate(getDuckToolChip, toolName);

    if (duckToolChip == "on") {
      return;
    }

    await setTimeout(200);
  }

  throw new Error(`Could not see ${toolName} turned on for Duck.ai.`);
}

function getDuckToolChip(toolName: string): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const toolButtons = document.querySelectorAll("button");
  let buttonName = "";
  let wasPreviousSpace = false;

  for (const toolButton of toolButtons) {
    if (toolButton.getAttribute("role") == "menuitemradio") {
      continue;
    }

    if (toolButton.closest("[role='menu']") != null) {
      continue;
    }

    const spacedButtonName = toolButton.textContent ?? "";

    buttonName = "";
    wasPreviousSpace = false;

    for (const character of spacedButtonName) {
      const isSpace = " \n\r\t\f\v\u00a0".includes(character);

      if (isSpace) {
        wasPreviousSpace = buttonName.length > 0;
        continue;
      }

      if (wasPreviousSpace) {
        buttonName += " ";
      }

      wasPreviousSpace = false;
      buttonName += character;
    }

    if (buttonName == toolName) {
      return "on";
    }
  }

  return "missing";
}

function clickDuckTool(toolName: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const menuChoices = document.querySelectorAll("[role='menuitemradio']");
  let buttonName = "";
  let wasPreviousSpace = false;

  for (const menuChoice of menuChoices) {
    const spacedButtonName = menuChoice.textContent ?? "";

    buttonName = "";
    wasPreviousSpace = false;

    for (const character of spacedButtonName) {
      const isSpace = " \n\r\t\f\v\u00a0".includes(character);

      if (isSpace) {
        wasPreviousSpace = buttonName.length > 0;
        continue;
      }

      if (wasPreviousSpace) {
        buttonName += " ";
      }

      wasPreviousSpace = false;
      buttonName += character;
    }

    if (buttonName.startsWith(toolName) == false) {
      continue;
    }

    if (menuChoice instanceof HTMLElement == false) {
      continue;
    }

    if (menuChoice.getAttribute("aria-checked") == "true") {
      return true;
    }

    menuChoice.click();

    return true;
  }

  return false;
}
