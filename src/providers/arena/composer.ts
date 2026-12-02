// Types a prompt into the Arena Direct composer and sends it.
// It fills the box, then clicks Send or presses Enter.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export async function sendPrompt(
  page: ChromeTab,
  prompt: string,
): Promise<void> {
  const composerSelectors = [
    'textarea[name="message"]',
    '[contenteditable="true"][role="textbox"]',
  ];
  const didFill = await page.fill(composerSelectors, prompt);
  const isComposerMissing = didFill == false;

  if (isComposerMissing) throw new Error("Arena composer was not found.");

  const didSubmit = await page.clickFirst([
    'button[aria-label="Send message"]',
  ]);

  if (didSubmit == false) await page.pressEnter();
}
