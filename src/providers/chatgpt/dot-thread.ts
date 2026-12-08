// Reads Dot's page. Dot is ChatGPT's one ongoing thread, shown at /dots/<id>.
// Each message is an article. Our messages carry the "self" class. Dot's own
// carry data-dot-message. A Dot message may end with reply chips.

import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";

export interface DotMessage {
  isOurs: boolean;
  text: string;
  choices: string[];
}

export const DOT_COMPOSER_SELECTOR =
  'div[contenteditable="true"][aria-label="Message"]';
export const DOT_SEND_SELECTOR = 'button[aria-label="Send"]';

// Playwright serializes this function into the page, where tsx's __name helper is unavailable.
// Keep every helper inline so no nested named function is rewritten during bundling.
// The sidebar lists Dot as "builtin:orbit:<id>". Dot's page is /dots/<id>.
export function getDotPageId(): string {
  const dotButton = document.querySelector(
    '[data-sidebar-destination^="builtin:orbit:"]',
  );

  if (dotButton == null) return "";

  const destination = dotButton.getAttribute("data-sidebar-destination") ?? "";

  return destination.slice("builtin:orbit:".length);
}

// Playwright serializes this function into the page, where tsx's __name helper is unavailable.
// Keep every helper inline so no nested named function is rewritten during bundling.
export function isDotWorking(): boolean {
  const typingIndicator = document.querySelector(
    '.typing-indicator[data-visible="true"]',
  );

  return typingIndicator != null;
}

// Playwright serializes this function into the page, where tsx's __name helper is unavailable.
// Keep every helper inline so no nested named function is rewritten during bundling.
// The text keeps one line per paragraph or list item. Chip labels sit inside the
// message too, so the text comes from the markdown blocks and not from the whole bubble.
export function getDotMessages(): DotMessage[] {
  const messages: DotMessage[] = [];
  const messageNodes = document.querySelectorAll("article.message-row");
  const blockSelector = "p, li, h1, h2, h3, h4, h5, h6, pre, blockquote, tr";

  for (const messageNode of messageNodes) {
    const contentNode = messageNode.querySelector(".message-content");

    if (contentNode == null) continue;

    const isOurs = messageNode.classList.contains("self");
    const lines: string[] = [];
    const markdownNodes = contentNode.querySelectorAll(
      "[data-markdown-text-style]",
    );

    for (const markdownNode of markdownNodes) {
      const outerMarkdown = markdownNode.parentElement?.closest(
        "[data-markdown-text-style]",
      );

      if (outerMarkdown != null) continue;

      const blockNodes = markdownNode.querySelectorAll(blockSelector);
      let leafBlockCount = 0;

      for (const blockNode of blockNodes) {
        if (blockNode.querySelector(blockSelector) != null) continue;

        const blockText = (blockNode.textContent ?? "").trim();

        if (blockText.length == 0) continue;

        lines.push(blockText);
        leafBlockCount += 1;
      }

      const hasNoBlocks = leafBlockCount == 0;

      if (hasNoBlocks) lines.push((markdownNode.textContent ?? "").trim());
    }

    const hasNoMarkdown = markdownNodes.length == 0;

    if (hasNoMarkdown) lines.push((contentNode.textContent ?? "").trim());

    const choices: string[] = [];
    const chipNodes = contentNode.querySelectorAll(
      "button[data-option-picker-choice]",
    );

    for (const chipNode of chipNodes) {
      const labelNode = chipNode.querySelector(".message-bubble-label");
      let chipText = chipNode.textContent ?? "";

      if (labelNode != null) chipText = labelNode.textContent ?? "";

      choices.push(chipText.trim());
    }

    messages.push({ isOurs, text: lines.join("\n"), choices });
  }

  return messages;
}

// Dot may post several bubbles for one prompt: a short "checking…" line, then
// the full answer. The answer is the last Dot bubble after our message. Bubbles
// before our message are Dot's own posts and are never the answer.
export function pickDotAnswer(
  messages: readonly DotMessage[],
  promptIndex: number,
): DotMessage | null {
  for (let index = messages.length - 1; index > promptIndex; index -= 1) {
    const message = messages[index];

    if (message == null) continue;
    if (message.isOurs) continue;

    return message;
  }

  return null;
}

// Names each message the way the shared prompt check reads a thread.
export function listDotTurns(messages: readonly DotMessage[]): PageTurn[] {
  const turns: PageTurn[] = [];

  for (const message of messages) {
    let speaker = "Dot";

    if (message.isOurs) speaker = "You";

    turns.push({ speaker, text: message.text });
  }

  return turns;
}
