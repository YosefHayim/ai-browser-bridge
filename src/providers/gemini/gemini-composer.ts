// Types a prompt into the Gemini composer and sends it.
// It fills the box, then clicks Send or presses Enter.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export async function sendPrompt(
  page: ChromeTab,
  prompt: string,
): Promise<void> {
  const composerSelectors = [
    '[aria-label="Enter a prompt for Gemini"]',
    "div.ql-editor",
  ];
  const didFill = await page.fill(composerSelectors, prompt);
  const isComposerMissing = didFill == false;

  if (isComposerMissing) throw new Error("Gemini composer was not found.");

  const didSubmit = await page.clickFirst([
    'button[aria-label="Send message"]',
    'button[aria-label*="Send" i]',
  ]);

  if (didSubmit == false) await page.pressEnter();
}
