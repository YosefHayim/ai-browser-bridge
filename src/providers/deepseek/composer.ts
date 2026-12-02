// Types a prompt into the DeepSeek composer and sends it.
// It fills the box, then presses Enter.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export async function sendPrompt(
  page: ChromeTab,
  prompt: string,
): Promise<void> {
  const composerSelectors = [
    'textarea[placeholder="Message DeepSeek"]',
    'textarea[name="search"]',
    "textarea",
  ];
  const didFill = await page.fill(composerSelectors, prompt);
  const isComposerMissing = didFill == false;

  if (isComposerMissing) throw new Error("DeepSeek composer was not found.");

  await page.pressEnter();
}
