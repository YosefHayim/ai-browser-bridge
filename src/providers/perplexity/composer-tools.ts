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
  if (tools.search) await choosePerplexitySearch(page);
  if (tools.research) await choosePerplexityResearch(page);
}

async function choosePerplexitySearch(page: ChromeTab): Promise<void> {
  const current = await page.evaluate(readPressedButton, "Search");

  if (current == "on") return;

  const clicked = await page.clickText("Search");

  if (clicked == false) {
    throw new Error("Could not choose Search on this Perplexity page.");
  }

  const shown = await page.evaluate(readPressedButton, "Search");

  if (shown == "on") return;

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
  var sawChip = false;

  while (Date.now() < deadline) {
    const blocked = await page.evaluate(researchUpgradeIsOpen);

    if (blocked == "open") {
      await closeResearchUpgrade(page);

      throw new Error(
        "Perplexity Deep Research is not available on this account.",
      );
    }

    const shown = await page.evaluate(readResearchChip);

    if (shown == "shown") sawChip = true;

    await setTimeout(200);
  }

  const blocked = await page.evaluate(researchUpgradeIsOpen);

  if (blocked == "open") {
    await closeResearchUpgrade(page);

    throw new Error(
      "Perplexity Deep Research is not available on this account.",
    );
  }

  if (sawChip) return;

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
  const text = (document.body?.textContent ?? "").toLowerCase();

  if (text.includes("per month") == false) return "closed";
  if (text.includes("perplexity max")) return "open";
  if (text.includes("billed yearly")) return "open";

  return "closed";
}

function readResearchChip(): string {
  const nodes = document.querySelectorAll("button, div, span");

  for (const node of nodes) {
    if (node.closest("[role='menu']") != null) continue;
    if (node.closest("[role='dialog']") != null) continue;
    if (node.closest("[role='alertdialog']") != null) continue;

    const text = (node.textContent ?? "").replace(/\s+/g, " ").trim();

    if (text.length == 0 || text.length > 40) continue;
    if (text.toLowerCase().includes("deep research") == false) continue;

    return "shown";
  }

  return "missing";
}
