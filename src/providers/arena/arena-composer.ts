// Types a prompt into the Arena Chat composer and sends it.
// The box is the ProseMirror editor. Send appears after the text is in it.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

export const ARENA_COMPOSER_SELECTOR =
  ".editor-content [contenteditable='true']";

const sendButton = 'button[aria-label="Send message"]';

export async function sendPrompt(
  page: ChromeTab,
  prompt: string,
): Promise<void> {
  const didFill = await page.fill([ARENA_COMPOSER_SELECTOR], prompt);
  const isComposerMissing = didFill == false;

  if (isComposerMissing) throw new Error("Arena composer was not found.");

  // Arena mounts Send after the text lands. An early click does not send.
  await setTimeout(300);

  var attempt = 0;

  while (attempt < 3) {
    const didSubmit = await page.clickFirst([sendButton]);
    const remaining = await page.evaluate(hasComposerPrompt, prompt);

    if (didSubmit && remaining != true) return;

    attempt += 1;

    const canRetrySend = attempt < 3;

    if (canRetrySend) await setTimeout(250);
  }

  await page.pressEnter();
}

function hasComposerPrompt(prompt: string): boolean {
  const composer = document.querySelector(
    ".editor-content [contenteditable='true']",
  );

  if (composer == null) return false;

  return (composer.textContent ?? "").includes(prompt);
}
