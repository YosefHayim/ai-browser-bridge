// Edits the last user prompt on the open ChatGPT page and sends it again.
// New words replace that prompt. Without them, the prompt is sent as it was.

import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const editButtonSettleMilliseconds = 300;
const editBoxTimeoutMilliseconds = 5_000;
const editBoxPollMilliseconds = 250;

// A turn can hold the answer too, and an answer can have its own Edit button,
// text box or Send button. Rewind never uses those.
const answerSelector = [
  '[data-message-author-role="assistant"]',
  '[data-conversation-role="assistant"]',
  '[data-content-search-unit-key$=":assistant"]',
].join(", ");

// Functions that run in the page cannot read answerSelector, so it is passed in.
interface MarkedTurn {
  rewindMark: string;
  answerSelector: string;
}

export async function rewindLastPrompt(
  page: ChromeTab,
  replacement?: string,
): Promise<void> {
  const newPrompt = (replacement ?? "").trim();
  const lastPrompt = await page.evaluate(getLastUserPrompt);

  if (lastPrompt == null) {
    throw new Error("No user message found to rewind.");
  }

  if (newPrompt.length == 0 && lastPrompt.length == 0) {
    throw new Error("Last user message is empty.");
  }

  // The edit box replaces the message on the page, so "the last user message"
  // is an older one by then. The mark keeps every step on the same message.
  const rewindMark = randomUUID();
  const markStep = await page.evaluate(markLastUserTurn, rewindMark);

  if (markStep != "marked") {
    throwRewindFailure(markStep);
  }

  const markedTurn: MarkedTurn = { rewindMark, answerSelector };

  await page.hover(`[data-bridge-rewind-turn="${rewindMark}"]`);
  await setTimeout(editButtonSettleMilliseconds);

  const editStep = await page.evaluate(clickLastUserEdit, markedTurn);

  if (editStep != "clicked") {
    throwRewindFailure(editStep);
  }

  await setTimeout(editButtonSettleMilliseconds);
  await waitForEditBox(page, markedTurn);

  if (newPrompt.length > 0) {
    const editBoxSelector = `[data-bridge-rewind-edit-box="${rewindMark}"]`;
    const didFill = await page.fill([editBoxSelector], newPrompt);

    if (didFill == false) {
      throwRewindFailure("missing-edit-box");
    }
  }

  let submitStep = await page.evaluate(clickRewindSubmit, markedTurn);
  let submitAttempt = 0;

  // The edit form paints Send after the prompt is filled.
  while (submitStep == "missing-submit" && submitAttempt < 5) {
    await setTimeout(editButtonSettleMilliseconds);
    submitStep = await page.evaluate(clickRewindSubmit, markedTurn);
    submitAttempt += 1;
  }

  if (submitStep != "clicked") {
    throwRewindFailure(submitStep);
  }
}

async function waitForEditBox(
  page: ChromeTab,
  markedTurn: MarkedTurn,
): Promise<void> {
  const deadline = Date.now() + editBoxTimeoutMilliseconds;

  while (Date.now() < deadline) {
    const editBoxStep = await page.evaluate(markEditBox, markedTurn);

    if (editBoxStep == "marked") {
      return;
    }

    await setTimeout(editBoxPollMilliseconds);
  }

  throwRewindFailure("missing-edit-box");
}

function throwRewindFailure(step: string): never {
  switch (step) {
    case "missing":
      throw new Error("No user message found to rewind.");
    case "missing-edit":
      throw new Error(
        "Could not find ChatGPT edit button for the last user message.",
      );
    case "missing-edit-box":
      throw new Error("The edit box did not open. Nothing was sent.");
    case "missing-submit":
      throw new Error("Could not find submit button for edited prompt.");
    default:
      throw new Error(`Could not rewind the last prompt (${step}).`);
  }
}

function getLastUserPrompt(): string | null {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const userBlocks = document.querySelectorAll(
    [
      '[data-message-author-role="user"]',
      '[data-conversation-role="user"]',
      "[data-user-message-bubble]",
      '[data-content-search-unit-key$=":user"]',
    ].join(", "),
  );
  const lastUserBlock = userBlocks.item(userBlocks.length - 1);

  if (lastUserBlock == null) {
    return null;
  }

  const messageNode = lastUserBlock.querySelector(
    '[data-markdown-text-tone="user-message"]',
  );
  const promptNode = messageNode ?? lastUserBlock;
  const promptWords = (promptNode.textContent ?? "").trim();

  if (promptWords.startsWith("You said:")) {
    return promptWords.slice("You said:".length).trim();
  }

  return promptWords;
}

function markLastUserTurn(rewindMark: string): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const userBlocks = document.querySelectorAll(
    [
      '[data-message-author-role="user"]',
      '[data-conversation-role="user"]',
      "[data-user-message-bubble]",
      '[data-content-search-unit-key$=":user"]',
    ].join(", "),
  );
  const lastUserBlock = userBlocks.item(userBlocks.length - 1);

  if (lastUserBlock == null) {
    return "missing";
  }

  const turn = lastUserBlock.closest(
    '[data-testid^="conversation-turn-"], [data-turn-key]',
  );
  const markedBlock = turn ?? lastUserBlock;

  markedBlock.setAttribute("data-bridge-rewind-turn", rewindMark);

  return "marked";
}

function clickLastUserEdit(markedTurn: MarkedTurn): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const buttons = document.querySelectorAll<HTMLElement>(
    `[data-bridge-rewind-turn="${markedTurn.rewindMark}"] button`,
  );
  let editButton: HTMLElement | null = null;
  let hiddenEditButton: HTMLElement | null = null;

  for (const button of buttons) {
    const testId = button.getAttribute("data-testid") ?? "";
    const ariaLabel = button.getAttribute("aria-label") ?? "";
    const buttonTitle = button.getAttribute("title") ?? "";
    const buttonWords = (button.textContent ?? "").replaceAll("\n", " ").trim();
    const isEditButton =
      testId == "edit-turn-button" ||
      testId == "edit-message-button" ||
      ariaLabel == "Edit message" ||
      ariaLabel.toLowerCase().includes("edit") ||
      buttonTitle == "Edit message" ||
      buttonWords == "Edit";

    const answer = button.closest(markedTurn.answerSelector);

    if (isEditButton == false || answer != null) {
      continue;
    }

    const isVisible =
      button.offsetParent != null || button.getClientRects().length > 0;

    if (isVisible) {
      editButton = button;
      break;
    }

    if (hiddenEditButton == null) {
      hiddenEditButton = button;
    }
  }

  if (editButton == null) {
    editButton = hiddenEditButton;
  }

  if (editButton == null) {
    return "missing-edit";
  }

  editButton.click();

  return "clicked";
}

// Looks only inside the marked turn. The rest of the page holds the normal
// message box, and filling that one would send a new message.
function markEditBox(markedTurn: MarkedTurn): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turn = document.querySelector(
    `[data-bridge-rewind-turn="${markedTurn.rewindMark}"]`,
  );

  if (turn == null) {
    return "missing-edit-box";
  }

  const textBoxes = turn.querySelectorAll<HTMLElement>(
    'textarea, [contenteditable="true"]',
  );

  for (const textBox of textBoxes) {
    const answer = textBox.closest(markedTurn.answerSelector);
    const isVisible =
      textBox.offsetParent != null || textBox.getClientRects().length > 0;

    if (answer == null && isVisible) {
      textBox.setAttribute(
        "data-bridge-rewind-edit-box",
        markedTurn.rewindMark,
      );

      return "marked";
    }
  }

  return "missing-edit-box";
}

function clickRewindSubmit(markedTurn: MarkedTurn): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const buttons = document.querySelectorAll<HTMLButtonElement>(
    `[data-bridge-rewind-turn="${markedTurn.rewindMark}"] button`,
  );

  for (const button of buttons) {
    const testId = button.getAttribute("data-testid") ?? "";
    const ariaLabel = button.getAttribute("aria-label") ?? "";
    const buttonWords = (button.textContent ?? "").replaceAll("\n", " ").trim();
    const isSubmitButton =
      testId == "send-button" ||
      ariaLabel == "Submit" ||
      ariaLabel == "Send" ||
      ariaLabel == "Send prompt" ||
      ariaLabel == "Send message" ||
      buttonWords == "Save & submit" ||
      buttonWords == "Submit" ||
      buttonWords == "Update" ||
      buttonWords == "Send";

    if (isSubmitButton == false) {
      continue;
    }

    const answer = button.closest(markedTurn.answerSelector);
    const isVisible =
      button.offsetParent != null || button.getClientRects().length > 0;

    // A click on a disabled button does nothing, so the caller looks again.
    if (answer == null && isVisible && button.disabled == false) {
      button.click();

      return "clicked";
    }
  }

  return "missing-submit";
}
