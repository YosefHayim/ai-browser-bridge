// Turns on a Gemini composer tool before the prompt is sent.
// Search Google and Create image are checkboxes on the Upload and tools menu.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { AskTools } from "@/chat/ask-chatgpt.ts";

export async function prepareGeminiFileField(page: ChromeTab): Promise<void> {
  const existing = await page.count('input[type="file"]');

  const hasFileField = existing > 0;

  if (hasFileField) return;

  await setGeminiToolsOpen(page, true);

  const deadline = Date.now() + 2_000;

  while (Date.now() < deadline) {
    const count = await page.count('input[type="file"]');

    const hasFileField = count > 0;

    if (hasFileField) return;

    await setTimeout(200);
  }
}

export async function finishGeminiFileField(page: ChromeTab): Promise<void> {
  await setGeminiToolsOpen(page, false);

  const stillOpen = await page.evaluate(geminiToolsAreOpen);

  if (stillOpen == false) return;

  await page.evaluate(pressEscape);
}

export async function chooseGeminiTools(
  page: ChromeTab,
  tools: AskTools,
): Promise<void> {
  const isSearchOn = tools.search;
  const isImageOn = tools.image;

  if (isSearchOn) await chooseGeminiTool(page, "Search Google");
  if (isImageOn) await chooseGeminiTool(page, "Create image");
}

async function chooseGeminiTool(
  page: ChromeTab,
  toolName: string,
): Promise<void> {
  await setGeminiToolsOpen(page, true);
  await waitForGeminiTool(page, toolName);

  const current = await page.evaluate(readGeminiCheck, toolName);

  if (current != "on") {
    const chosen = await page.clickText(toolName);

    if (chosen == false) {
      throw new Error(`Could not choose ${toolName} on this Gemini page.`);
    }

    await setGeminiToolsOpen(page, true);
    await waitForGeminiTool(page, toolName);
  }

  const geminiToolReading = await page.evaluate(readGeminiCheck, toolName);

  await setGeminiToolsOpen(page, false);

  if (geminiToolReading != "on") {
    throw new Error(`Could not see ${toolName} turned on for Gemini.`);
  }
}

async function waitForGeminiTool(
  page: ChromeTab,
  toolName: string,
): Promise<void> {
  const deadline = Date.now() + 2_000;

  while (Date.now() < deadline) {
    const current = await page.evaluate(readGeminiCheck, toolName);

    if (current != "missing") return;

    await setTimeout(200);
  }
}

async function setGeminiToolsOpen(
  page: ChromeTab,
  shouldOpen: boolean,
): Promise<void> {
  const isOpen = await page.evaluate(geminiToolsAreOpen);

  if (isOpen == shouldOpen) return;

  const clicked = await page.evaluate(clickGeminiTools);

  if (clicked == true) return;

  throw new Error("Could not open the Gemini tools menu.");
}

function pressEscape(): void {
  document.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      bubbles: true,
    }),
  );
}

function geminiToolsAreOpen(): boolean {
  return document.querySelector("[role='menuitemcheckbox']") != null;
}

function clickGeminiTools(): boolean {
  const button = document.querySelector('[aria-label="Upload and tools"]');

  if (button instanceof HTMLElement == false) return false;

  button.click();

  return true;
}

function readGeminiCheck(toolName: string): string {
  const menuChoices = document.querySelectorAll("[role='menuitemcheckbox']");
  const expected = toolName.toLowerCase();

  for (const menuChoice of menuChoices) {
    const choiceLabel = (menuChoice.textContent ?? "")
      .replace(/\s+/g, " ")
      .trim();

    if (choiceLabel.toLowerCase() != expected) continue;

    if (menuChoice.getAttribute("aria-checked") == "true") return "on";

    return "off";
  }

  return "missing";
}
