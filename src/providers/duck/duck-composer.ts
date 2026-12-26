// Types a prompt into the Duck.ai composer and sends it.
// The Ask button enables after the text lands, so this waits and then clicks it.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const askButton = 'button[aria-label="Ask"]';

export async function sendPrompt(
  page: ChromeTab,
  prompt: string,
): Promise<void> {
  const composerSelectors = [
    'textarea[name="user-prompt"]',
    '[data-testid="duckai-chat-input"] textarea',
  ];
  const didFill = await page.fill(composerSelectors, prompt);
  const isComposerMissing = didFill == false;

  if (isComposerMissing) {
    throw new Error("Duck.ai composer was not found.");
  }

  await setTimeout(300);

  let attempt = 0;

  while (attempt < 3) {
    const didSubmit = await page.clickFirst([askButton]);
    const remaining = await page.evaluate(hasComposerPrompt, prompt);

    if (didSubmit && remaining != true) {
      return;
    }

    attempt += 1;

    const canRetrySend = attempt < 3;

    if (canRetrySend) {
      await setTimeout(250);
    }
  }

  await page.pressEnter();
}

function hasComposerPrompt(prompt: string): boolean {
  const textarea = document.querySelector('textarea[name="user-prompt"]');

  if (textarea instanceof HTMLTextAreaElement == false) {
    return false;
  }

  return textarea.value.includes(prompt);
}
