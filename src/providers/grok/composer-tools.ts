// Turns on Grok image creation before the prompt is sent.
// Create an image opens Image options on the composer.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { AskTools } from "@/chat/ask-chatgpt.ts";

export async function chooseGrokTools(
  page: ChromeTab,
  tools: AskTools,
): Promise<void> {
  if (tools.image == false) return;

  const alreadyOn = await page.evaluate(readImageChoice);

  if (alreadyOn == "shown") return;

  const deadline = Date.now() + 4_000;
  var clicked = false;

  while (Date.now() < deadline && clicked == false) {
    clicked = await page.clickText("Create an image");

    if (clicked == false) await setTimeout(250);
  }

  if (clicked == false) {
    throw new Error("Could not choose Create an image on this Grok page.");
  }

  const confirmDeadline = Date.now() + 2_000;

  while (Date.now() < confirmDeadline) {
    const imageChoice = await page.evaluate(readImageChoice);

    if (imageChoice == "shown") return;

    await setTimeout(200);
  }

  throw new Error("Could not see Image options on the Grok composer.");
}

function readImageChoice(): string {
  const buttons = document.querySelectorAll("button");

  for (const button of buttons) {
    if (button.getAttribute("aria-label") == "Image options") return "shown";
  }

  return "missing";
}
