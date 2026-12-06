// Types a prompt into the Grok composer and sends it.
// It fills the box, then clicks Send or presses Enter.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export async function sendPrompt(
  page: ChromeTab,
  prompt: string,
): Promise<void> {
  const composerSelectors = [
    '[aria-label="Message Grok"]',
    '[aria-label="Ask Grok anything"]',
    "div.tiptap.ProseMirror",
  ];
  const didFill = await page.fill(composerSelectors, prompt);
  const isComposerMissing = didFill == false;

  if (isComposerMissing) throw new Error("Grok composer was not found.");

  const didSubmit = await page.clickFirst(['button[aria-label="Send"]']);

  if (didSubmit == false) await page.pressEnter();
}
