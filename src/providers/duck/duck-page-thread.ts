// Reads the turns showing on the open Duck.ai page.
// The text comes from the page, not from the saved exchange log.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { collapsePageWords } from "@/providers/shared-page/page-text.ts";

export async function getPageThread(page: ChromeTab): Promise<PageTurn[]> {
  const listedTurns = await page.evaluate(getDuckTurns);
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

function getDuckTurns(): ListedTurn[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turns: ListedTurn[] = [];
  const userTurn = '[data-testid="user-message"] p';
  const assistantTurn =
    'div[id*="-assistant-message-"]:not([id^="heading-"]) .space-y-4';
  const turnNodes = document.querySelectorAll(`${userTurn}, ${assistantTurn}`);
  var speaker = "";

  for (const turnNode of turnNodes) {
    const parent = turnNode.parentElement;

    if (parent != null && parent.closest(".space-y-4") != null) continue;

    const isUser = turnNode.closest("[data-testid='user-message']") != null;

    speaker = "Duck.ai";

    if (isUser) speaker = "You";

    turns.push({ speaker, text: turnNode.textContent ?? "" });
  }

  return turns;
}
