// Types a prompt into the Perplexity composer and sends it.
// It fills the box, then clicks Submit or presses Enter.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export async function sendPrompt(
  page: ChromeTab,
  prompt: string,
): Promise<void> {
  const composerSelectors = [
    '[aria-label="Ask anything…"]',
    "#ask-input",
    "textarea",
  ];
  const didFill = await page.fill(composerSelectors, prompt);
  const isComposerMissing = didFill == false;

  if (isComposerMissing) throw new Error("Perplexity composer was not found.");

  const didSubmit = await page.clickFirst(['button[aria-label="Submit"]']);

  if (didSubmit == false) await page.pressEnter();
}
