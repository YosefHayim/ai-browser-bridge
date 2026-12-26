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

  if (isComposerMissing) {
    throw new Error("Arena composer was not found.");
  }

  // Arena mounts Send after the text lands. An early click does not send.
  await setTimeout(300);

  let attempt = 0;

  while (attempt < 3) {
    const didSubmit = await page.clickFirst([sendButton]);

    await requireNoArenaSecurityCheck(page);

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

  // Arena opens its security check a moment after the send.
  await setTimeout(1_000);
  await requireNoArenaSecurityCheck(page);
}

async function requireNoArenaSecurityCheck(page: ChromeTab): Promise<void> {
  const isSecurityCheckShowing = await page.evaluate(
    isArenaSecurityCheckShowing,
  );

  if (isSecurityCheckShowing != true) {
    return;
  }

  throw new Error(
    "Arena is showing a security check. Finish it in the bridge Chrome window, then ask again.",
  );
}

function isArenaSecurityCheckShowing(): boolean {
  // Playwright serializes this function into the page, so it stays self-contained.
  const dialogs = document.querySelectorAll(
    "[role='dialog'], [role='alertdialog']",
  );

  for (const dialog of dialogs) {
    const dialogWords = dialog.textContent ?? "";

    if (dialogWords.includes("Security Verification")) {
      return true;
    }
  }

  return false;
}

function hasComposerPrompt(prompt: string): boolean {
  const composer = document.querySelector(
    ".editor-content [contenteditable='true']",
  );

  if (composer == null) {
    return false;
  }

  return (composer.textContent ?? "").includes(prompt);
}
