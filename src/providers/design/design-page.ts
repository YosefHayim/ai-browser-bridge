// Opens a design and its chat on claude.ai, and presses the page's buttons.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { pickPathSegment } from "@/providers/shared-page/conversation-url.ts";

export const DESIGN_LIST_URL = "https://claude.ai/artifacts/design";

const CHAT_BUTTON = 'button[aria-label="Chat with Claude"]';
const SHARE_BUTTON = 'button[aria-label^="Share"]';
const SIGN_IN_LINK = 'a[href*="/login"]';
const MARKED_BUTTON = "[data-bridge-design-button]";

const PAGE_WAIT_MILLISECONDS = 20_000;
const PAGE_PAUSE_MILLISECONDS = 250;

interface WantedButton {
  label: string;
  isInDialog: boolean;
}

export function getDesignUrl(designId: string): string {
  return `https://claude.ai/artifact/${encodeURIComponent(designId)}`;
}

export async function openDesign(
  page: ChromeTab,
  designId: string,
): Promise<void> {
  await page.goto(getDesignUrl(designId));

  const deadline = Date.now() + PAGE_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    const shareButtonCount = await page.count(SHARE_BUTTON);

    if (shareButtonCount > 0) {
      return;
    }

    await requireClaudeSignIn(page);
    await setTimeout(PAGE_PAUSE_MILLISECONDS);
  }

  throw new Error(
    `Could not open design ${designId}. Run bridge design list to see your designs. An old project must be moved to Claude first.`,
  );
}

// Opens the chat beside the open design, and returns the chat's id.
export async function openDesignChat(page: ChromeTab): Promise<string> {
  const deadline = Date.now() + PAGE_WAIT_MILLISECONDS;

  // The button appears a moment after the design does.
  while (Date.now() < deadline) {
    const isPressed = await page.clickFirst([CHAT_BUTTON]);

    if (isPressed) {
      return await waitForChatId(page);
    }

    await setTimeout(PAGE_PAUSE_MILLISECONDS);
  }

  throw new Error(
    "This design has no Chat button, so nothing was sent. An empty design has none: make a new one with bridge design create.",
  );
}

// The Design tile makes an empty design and opens the chat beside it.
export async function startDesign(page: ChromeTab): Promise<string> {
  const isStarted = await waitAndPressButton(page, {
    label: "Design",
    isInDialog: false,
  });

  if (isStarted == false) {
    await requireClaudeSignIn(page);

    throw new Error("The Design button was not found, so nothing was made.");
  }

  return await waitForChatId(page);
}

export async function waitAndPressButton(
  page: ChromeTab,
  wantedButton: WantedButton,
): Promise<boolean> {
  const deadline = Date.now() + PAGE_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    const isPressed = await pressButton(page, wantedButton);

    if (isPressed) {
      return true;
    }

    await setTimeout(PAGE_PAUSE_MILLISECONDS);
  }

  return false;
}

export async function pressButton(
  page: ChromeTab,
  wantedButton: WantedButton,
): Promise<boolean> {
  const isShown = await isButtonShown(page, wantedButton);

  if (isShown == false) {
    return false;
  }

  return await page.clickFirst([MARKED_BUTTON]);
}

export async function isButtonShown(
  page: ChromeTab,
  wantedButton: WantedButton,
): Promise<boolean> {
  return await page.evaluate(markButton, wantedButton);
}

// The Share button people see is drawn inside the design's own frame. The page
// keeps an invisible one that opens the same dialog, and a normal click skips
// invisible buttons, so press it from inside the page.
export async function pressShare(page: ChromeTab): Promise<void> {
  const isPressed = await page.evaluate(pressHiddenButton, SHARE_BUTTON);

  if (isPressed == false) {
    throw new Error("The Share button of this design was not found.");
  }
}

export async function requireClaudeSignIn(page: ChromeTab): Promise<void> {
  const signInLinkCount = await page.count(SIGN_IN_LINK);
  const isOnSignInPage = page.url().includes("/login");

  if (signInLinkCount > 0 || isOnSignInPage) {
    throw new Error(
      "Claude is not signed in. Sign in once in the bridge Chrome.",
    );
  }
}

async function waitForChatId(page: ChromeTab): Promise<string> {
  const deadline = Date.now() + PAGE_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    const chatId = pickPathSegment(page.url(), "/chat/");

    if (chatId != null) {
      return chatId;
    }

    await setTimeout(PAGE_PAUSE_MILLISECONDS);
  }

  throw new Error("The design's chat did not open, so nothing was sent.");
}

function pressHiddenButton(selector: string): boolean {
  const button = document.querySelector(selector);

  if (button instanceof HTMLElement == false) {
    return false;
  }

  button.click();

  return true;
}

function markButton(wantedButton: WantedButton): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const mark = "data-bridge-design-button";

  for (const oldButton of document.querySelectorAll(`[${mark}]`)) {
    oldButton.removeAttribute(mark);
  }

  let buttonSelector = "button";

  if (wantedButton.isInDialog) {
    buttonSelector = '[role="dialog"] button';
  }

  for (const button of document.querySelectorAll(buttonSelector)) {
    const isHidden = button.getClientRects().length == 0;
    const isDisabled = button.hasAttribute("disabled");

    if (isHidden || isDisabled) {
      continue;
    }

    // A button can hold an icon letter beside its name, so read each part.
    for (const buttonPart of [button, ...button.querySelectorAll("*")]) {
      if (buttonPart.textContent?.trim() == wantedButton.label) {
        button.setAttribute(mark, "");

        return true;
      }
    }
  }

  return false;
}
