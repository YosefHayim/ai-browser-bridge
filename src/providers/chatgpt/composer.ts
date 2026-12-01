// Types a prompt into the ChatGPT composer and sends it.
// It fills the box, then clicks Send or presses Enter.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export async function sendPrompt(
  page: ChromeTab,
  prompt: string,
): Promise<void> {
  const composerSelectors = [
    'textarea[name="prompt-textarea"]',
    '[contenteditable="true"][role="textbox"]',
    '[contenteditable="true"]',
    "textarea",
  ];
  const didFill = await page.fill(composerSelectors, prompt);
  const isComposerMissing = didFill == false;

  if (isComposerMissing) throw new Error("ChatGPT composer was not found");

  const submitSelectors = [
    'button[data-testid="send-button"]',
    'button[aria-label="Send message"]',
    'button[aria-label="Send prompt"]',
    'button[aria-label="Send"]',
    'button[aria-label="Submit"]',
  ];
  const didSubmit = await page.clickFirst(submitSelectors);

  if (didSubmit == false) await page.pressEnter();
}
