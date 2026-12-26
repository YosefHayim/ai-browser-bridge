// Turns a connector on in the open ChatGPT composer.
// It uses the plus menu in the chat. It does not open the plugins page.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const plusButtons = [
  'button[data-testid="composer-plus-btn"]',
  'button[aria-label="Add files and more"]',
  'button[aria-label="Add photos & files"]',
  'button[aria-label="Open attachments menu"]',
];

const connectorChipWaitMilliseconds = 5_000;
const connectorChipPollMilliseconds = 200;

export async function turnOnChatConnector(
  page: ChromeTab,
  connectorName: string,
): Promise<void> {
  const trimmedName = connectorName.trim();

  if (trimmedName.length == 0) {
    throw new Error("Chat connector needs a name.");
  }

  const alreadyOn = await page.evaluate(getComposerConnector, trimmedName);

  if (alreadyOn == "shown") {
    return;
  }

  const opened = await page.clickFirst(plusButtons);

  if (opened == false) {
    throw new Error("Could not open the ChatGPT plus menu.");
  }

  const chosen = await page.evaluate(clickConnectorButton, trimmedName);

  if (chosen != "clicked") {
    await page.evaluate(dismissPlusMenu);

    throw new Error(`Could not turn on ${trimmedName} in this chat.`);
  }

  const chipDeadline = Date.now() + connectorChipWaitMilliseconds;

  while (Date.now() < chipDeadline) {
    const chip = await page.evaluate(getComposerConnector, trimmedName);

    if (chip == "shown") {
      return;
    }

    await setTimeout(connectorChipPollMilliseconds);
  }

  throw new Error(`Could not see ${trimmedName} on the ChatGPT composer.`);
}

function getComposerConnector(connectorName: string): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  // An enabled connector shows as its name on a label in the composer form.
  const composerForm = document.querySelector("form");

  if (composerForm == null) {
    return "missing";
  }

  const labels = composerForm.querySelectorAll("span");
  let labelName = "";

  for (const label of labels) {
    labelName = (label.textContent ?? "").replaceAll("\n", " ").trim();

    if (labelName == connectorName) {
      return "shown";
    }
  }

  return "missing";
}

function clickConnectorButton(connectorName: string): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const connectorButtons = document.querySelectorAll(
    'button[data-list-navigation-item="true"]',
  );
  let buttonName = "";

  for (const connectorButton of connectorButtons) {
    buttonName = connectorButton.getAttribute("aria-label") ?? "";

    if (buttonName.length == 0) {
      buttonName = connectorButton.textContent ?? "";
    }

    buttonName = buttonName.replaceAll("\n", " ").trim();

    if (buttonName.includes(connectorName) == false) {
      continue;
    }

    if (connectorButton instanceof HTMLElement) {
      connectorButton.click();
    }

    return "clicked";
  }

  return "missing";
}

function dismissPlusMenu(): void {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
}
