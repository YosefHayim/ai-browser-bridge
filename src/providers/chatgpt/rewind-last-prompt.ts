// Edits the last user prompt on the open ChatGPT page and sends it again.
// A replacement replaces that prompt. When it is omitted, the same prompt is sent.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const editButtonSettleMilliseconds = 300;

export async function rewindLastPrompt(
  page: ChromeTab,
  replacement?: string,
): Promise<void> {
  const lastPrompt = await page.evaluate(getLastUserPrompt);

  if (typeof lastPrompt != "string" || lastPrompt == "missing") {
    throw new Error("No user message found to rewind.");
  }

  let nextPrompt = lastPrompt.trim();

  if (replacement != null && replacement.trim().length > 0) {
    nextPrompt = replacement.trim();
  }

  if (nextPrompt.length == 0) {
    throw new Error("Last user message is empty.");
  }

  const turnSelector = await page.evaluate(getLastUserTurnSelector);

  if (turnSelector != "missing") {
    await page.hover(turnSelector);
  }

  await setTimeout(editButtonSettleMilliseconds);

  const editStep = await page.evaluate(clickLastUserEdit);

  if (editStep != "clicked") {
    throwRewindFailure(editStep);
  }

  await setTimeout(editButtonSettleMilliseconds);

  const fillStep = await page.evaluate(fillRewindEditor, nextPrompt);

  if (fillStep != "filled") {
    throwRewindFailure(fillStep);
  }

  let submitStep = await page.evaluate(clickRewindSubmit);
  let submitAttempt = 0;

  // The edit form paints Send after the prompt is filled.
  while (submitStep == "missing-submit" && submitAttempt < 5) {
    await setTimeout(editButtonSettleMilliseconds);
    submitStep = await page.evaluate(clickRewindSubmit);
    submitAttempt += 1;
  }

  if (submitStep != "clicked") {
    throwRewindFailure(submitStep);
  }
}

function throwRewindFailure(step: string): never {
  switch (step) {
    case "missing":
    case "missing-user":
      throw new Error("No user message found to rewind.");
    case "missing-edit":
      throw new Error(
        "Could not find ChatGPT edit button for the last user message.",
      );
    case "missing-editor":
      throw new Error(
        "Could not find editable prompt field after clicking edit.",
      );
    case "missing-submit":
      throw new Error("Could not find submit button for edited prompt.");
    default:
      throw new Error(`Could not rewind the last prompt (${step}).`);
  }
}

function getLastUserPrompt(): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  // "Draw\n  a fox" becomes "Draw a fox".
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

  const messageNode = lastUserBlock.querySelector<HTMLElement>(
    '[data-markdown-text-tone="user-message"]',
  );
  let spacedWords = lastUserBlock.textContent ?? "";

  if (messageNode != null) {
    // biome-ignore lint/performance/useDomNodeTextContent: the rendered text keeps the line breaks
    spacedWords = messageNode.innerText;
  }

  let collapsedWords = "";
  let wasPreviousSpace = false;

  for (const character of spacedWords) {
    const space = " \n\r\t\f\v\u00a0".includes(character);

    if (space) {
      wasPreviousSpace = collapsedWords.length > 0;
      continue;
    }

    if (wasPreviousSpace) {
      collapsedWords += " ";
    }

    wasPreviousSpace = false;
    collapsedWords += character;
  }

  if (collapsedWords.startsWith("You said:")) {
    collapsedWords = collapsedWords.slice("You said:".length).trim();
  }

  return collapsedWords;
}

function getLastUserTurnSelector(): string {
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

  let turn: Element | null = lastUserBlock;

  while (turn != null) {
    const testId = turn.getAttribute("data-testid") ?? "";
    // conversation-turn-4 is a turn test id. Anything else is left alone.
    const turnPrefix = "conversation-turn-";
    const isTurnTestId =
      testId.startsWith(turnPrefix) &&
      testId.length > turnPrefix.length &&
      testId.includes('"') == false &&
      testId.includes("]") == false;

    if (isTurnTestId) {
      return `[data-testid="${testId}"]`;
    }

    const turnKey = turn.getAttribute("data-turn-key");
    const hasSafeTurnKey =
      turnKey != null &&
      turnKey.length > 0 &&
      turnKey.includes('"') == false &&
      turnKey.includes("]") == false;

    if (hasSafeTurnKey) {
      return `[data-turn-key="${turnKey}"]`;
    }

    turn = turn.parentElement;
  }

  return "missing";
}

function clickLastUserEdit(): string {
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

  let turn: Element | null = lastUserBlock;
  let scoped: Element = lastUserBlock;

  while (turn != null) {
    const testId = turn.getAttribute("data-testid") ?? "";
    const hasTurnKey = turn.hasAttribute("data-turn-key");

    if (testId.startsWith("conversation-turn-") || hasTurnKey) {
      scoped = turn;
      break;
    }

    turn = turn.parentElement;
  }

  const buttons = scoped.querySelectorAll("button");
  let editButton: HTMLElement | null = null;
  let hiddenEditButton: HTMLElement | null = null;

  for (const button of buttons) {
    if (button instanceof HTMLElement == false) {
      continue;
    }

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

    if (isEditButton == false) {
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

function fillRewindEditor(replacementPrompt: string): string {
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

  let turn: Element | null = lastUserBlock;
  let scoped: Element = lastUserBlock;

  while (turn != null) {
    const testId = turn.getAttribute("data-testid") ?? "";
    const hasTurnKey = turn.hasAttribute("data-turn-key");

    if (testId.startsWith("conversation-turn-") || hasTurnKey) {
      scoped = turn;
      break;
    }

    turn = turn.parentElement;
  }

  const editorSelector = [
    'textarea[name="prompt-textarea"]',
    '[contenteditable="true"][role="textbox"]',
    '[contenteditable="true"]',
    "textarea",
  ].join(", ");
  const editorScopes: ParentNode[] = [scoped, document];
  let editor: HTMLElement | null = null;

  for (const editorScope of editorScopes) {
    if (editor != null) {
      break;
    }

    const candidates = editorScope.querySelectorAll(editorSelector);

    for (const candidate of candidates) {
      if (candidate instanceof HTMLElement == false) {
        continue;
      }

      const isVisible =
        candidate.offsetParent != null || candidate.getClientRects().length > 0;

      if (isVisible == false) {
        continue;
      }

      editor = candidate;
      break;
    }
  }

  if (editor == null) {
    return "missing-editor";
  }

  editor.focus();

  if (
    editor instanceof HTMLTextAreaElement ||
    editor instanceof HTMLInputElement
  ) {
    editor.value = replacementPrompt;
  } else {
    editor.textContent = replacementPrompt;
  }

  editor.dispatchEvent(new Event("input", { bubbles: true }));

  return "filled";
}

function clickRewindSubmit(): string {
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

  let turn: Element | null = lastUserBlock;
  let scoped: Element = lastUserBlock;

  while (turn != null) {
    const testId = turn.getAttribute("data-testid") ?? "";
    const hasTurnKey = turn.hasAttribute("data-turn-key");

    if (testId.startsWith("conversation-turn-") || hasTurnKey) {
      scoped = turn;
      break;
    }

    turn = turn.parentElement;
  }

  const submitScopes: ParentNode[] = [scoped, document];
  let submitButton: HTMLElement | null = null;
  let hiddenSubmit: HTMLElement | null = null;

  for (const submitScope of submitScopes) {
    if (submitButton != null) {
      break;
    }

    const buttons = submitScope.querySelectorAll("button");

    for (const button of buttons) {
      if (button instanceof HTMLElement == false) {
        continue;
      }

      const testId = button.getAttribute("data-testid") ?? "";
      const ariaLabel = button.getAttribute("aria-label") ?? "";
      const buttonWords = (button.textContent ?? "")
        .replaceAll("\n", " ")
        .trim();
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

      const isVisible =
        button.offsetParent != null || button.getClientRects().length > 0;

      if (isVisible) {
        submitButton = button;
        break;
      }

      if (hiddenSubmit == null) {
        hiddenSubmit = button;
      }
    }
  }

  if (submitButton == null) {
    submitButton = hiddenSubmit;
  }

  if (submitButton == null) {
    return "missing-submit";
  }

  submitButton.click();

  return "clicked";
}
