// Reads the turns showing on the open Perplexity page.
// The text comes from the page, not from the saved exchange log.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { collapsePageWords } from "@/providers/page-text.ts";

export async function getPageThread(page: ChromeTab): Promise<PageTurn[]> {
  const listedTurns = await page.evaluate(getPerplexityTurns);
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

function getPerplexityTurns(): ListedTurn[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turns: ListedTurn[] = [];
  const turnNodes = document.querySelectorAll('[class*="user-bubble"], .prose');
  var speaker = "";
  var ancestor: Element | null = null;

  for (const turnNode of turnNodes) {
    const isUser = turnNode.matches('[class*="user-bubble"]');

    ancestor = turnNode.parentElement;

    if (
      isUser &&
      ancestor != null &&
      ancestor.closest('[class*="user-bubble"]') != null
    ) {
      continue;
    }

    if (isUser == false && turnNode.closest('[class*="user-bubble"]') != null) {
      continue;
    }

    if (
      isUser == false &&
      ancestor != null &&
      ancestor.closest(".prose") != null
    ) {
      continue;
    }

    speaker = "Perplexity";

    if (isUser) speaker = "You";

    turns.push({ speaker, text: turnNode.textContent ?? "" });
  }

  return turns;
}
