// Turns on a Perplexity composer tool before the prompt is sent.
// Search is the pressed mode button. Deep Research is a row on the add menu.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { AskTools } from "@/chat/ask-chatgpt.ts";

const addButton = '[aria-label="Add files, plugins, and more"]';

export async function choosePerplexityTools(
  page: ChromeTab,
  tools: AskTools,
): Promise<void> {
  const isSearchOn = tools.search;
  const isResearchOn = tools.research;

  if (isSearchOn) await choosePerplexitySearch(page);
  if (isResearchOn) await choosePerplexityResearch(page);
}

async function choosePerplexitySearch(page: ChromeTab): Promise<void> {
  const current = await page.evaluate(readPressedButton, "Search");

  if (current == "on") return;

  const clicked = await page.clickText("Search");

  if (clicked == false) {
    throw new Error("Could not choose Search on this Perplexity page.");
  }

  const searchToggle = await page.evaluate(readPressedButton, "Search");

  if (searchToggle == "on") return;

  throw new Error("Could not see Search turned on for Perplexity.");
}

async function choosePerplexityResearch(page: ChromeTab): Promise<void> {
  const opened = await page.clickFirst([addButton]);

  if (opened == false) {
    throw new Error("Could not open the Perplexity tools menu.");
  }

  const chosen = await page.clickText("Deep Research");

  if (chosen == false) {
    throw new Error("Could not choose Deep Research on this Perplexity page.");
  }

  const deadline = Date.now() + 2_000;
  var isChipShown = false;

  while (Date.now() < deadline) {
    const blocked = await page.evaluate(researchUpgradeIsOpen);

    if (blocked == "open") {
      await closeResearchUpgrade(page);

      throw new Error(
        "Perplexity Deep Research is not available on this account.",
      );
    }

    const researchChip = await page.evaluate(readResearchChip);

    if (researchChip == "shown") isChipShown = true;

    await setTimeout(200);
  }

  const blocked = await page.evaluate(researchUpgradeIsOpen);

  if (blocked == "open") {
    await closeResearchUpgrade(page);

    throw new Error(
      "Perplexity Deep Research is not available on this account.",
    );
  }

  if (isChipShown) return;

  throw new Error("Could not see Deep Research on the Perplexity composer.");
}

async function closeResearchUpgrade(page: ChromeTab): Promise<void> {
  await page.clickFirst(["button[aria-label='Close']"]);
}

function readPressedButton(label: string): string {
  const buttons = document.querySelectorAll("button");

  for (const button of buttons) {
    if (button.getAttribute("aria-label") != label) continue;

    const pressed = button.getAttribute("aria-pressed");

    if (pressed == null) continue;

    if (pressed == "true") return "on";

    return "off";
  }

  return "missing";
}

function researchUpgradeIsOpen(): string {
  const pageCopy = (document.body?.textContent ?? "").toLowerCase();

  if (pageCopy.includes("per month") == false) return "closed";
  if (pageCopy.includes("perplexity max")) return "open";
  if (pageCopy.includes("billed yearly")) return "open";

  return "closed";
}

function readResearchChip(): string {
  const chipNodes = document.querySelectorAll("button, div, span");

  for (const chipNode of chipNodes) {
    if (chipNode.closest("[role='menu']") != null) continue;
    if (chipNode.closest("[role='dialog']") != null) continue;
    if (chipNode.closest("[role='alertdialog']") != null) continue;

    const chipLabel = (chipNode.textContent ?? "").replace(/\s+/g, " ").trim();
    const isChipLabelOutOfRange =
      chipLabel.length == 0 || chipLabel.length > 40;

    if (isChipLabelOutOfRange) continue;
    if (chipLabel.toLowerCase().includes("deep research") == false) continue;

    return "shown";
  }

  return "missing";
}
