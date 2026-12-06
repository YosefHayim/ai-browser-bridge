// Reads the turns showing on the open Gemini page.
// The text comes from the page, not from the saved exchange log.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { collapsePageWords } from "@/providers/page-text.ts";

export async function getPageThread(page: ChromeTab): Promise<PageTurn[]> {
  const listedTurns = await page.evaluate(getGeminiTurns);
  const turns: PageTurn[] = [];

  for (const turn of listedTurns) {
    const collapsedTurn = collapsePageWords(turn.text);
    const isEmpty = collapsedTurn.length == 0;

    if (isEmpty) continue;

    turns.push({ speaker: turn.speaker, text: collapsedTurn });
  }

  return turns;
}

interface ListedTurn {
  speaker: string;
  text: string;
}

function getGeminiTurns(): ListedTurn[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turns: ListedTurn[] = [];
  const userSelector =
    "user-query, .query-text, .user-query, [data-message-author='user']";
  const assistantSelector =
    "model-response, message-content, .model-response-text, .response-content";
  const turnNodes = document.querySelectorAll(
    `${userSelector}, ${assistantSelector}`,
  );
  var speaker = "";
  var ancestor: Element | null = null;

  for (const turnNode of turnNodes) {
    const isUser = turnNode.matches(userSelector);

    ancestor = turnNode.parentElement;

    if (isUser == false && turnNode.closest(userSelector) != null) continue;

    if (isUser && ancestor != null && ancestor.closest(userSelector) != null) {
      continue;
    }

    if (
      isUser == false &&
      ancestor != null &&
      ancestor.closest(assistantSelector) != null
    ) {
      continue;
    }

    speaker = "Gemini";

    if (isUser) speaker = "You";

    turns.push({ speaker, text: turnNode.textContent ?? "" });
  }

  return turns;
}
