// Types a prompt into the DeepSeek composer and sends it.
// A file turn ignores Enter, so this clicks the send circle once the text is in the box.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const sendCircle = "div.ds-button--primary.ds-button--circle";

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

  // DeepSeek enables the circle after the text lands. An early click does not send.
  await setTimeout(300);

  var attempt = 0;

  while (attempt < 3) {
    const didSubmit = await page.clickFirst([sendCircle]);
    const remaining = await page.evaluate(composerHoldsPrompt, prompt);

    if (didSubmit && remaining != true) return;

    attempt += 1;

    const canRetrySend = attempt < 3;

    if (canRetrySend) await setTimeout(250);
  }

  await page.pressEnter();
}

function composerHoldsPrompt(prompt: string): boolean {
  const textarea = document.querySelector("textarea");

  if (textarea instanceof HTMLTextAreaElement == false) return false;

  return textarea.value.includes(prompt);
}
