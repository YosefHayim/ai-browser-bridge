// Reads the turns showing on the open Claude page.
// The text comes from the page, not from the saved exchange log.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { collapsePageWords } from "@/providers/page-text.ts";

export async function getPageThread(page: ChromeTab): Promise<PageTurn[]> {
  const listedTurns = await page.evaluate(getClaudeTurns);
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

function getClaudeTurns(): ListedTurn[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turns: ListedTurn[] = [];
  const turnNodes = document.querySelectorAll(
    '[data-testid="user-message"], .standard-markdown',
  );
  var speaker = "";

  for (const turnNode of turnNodes) {
    const isUser = turnNode.getAttribute("data-testid") == "user-message";
    const insideUser = turnNode.closest('[data-testid="user-message"]');

    if (isUser == false && insideUser != null) continue;

    speaker = "Claude";

    if (isUser) speaker = "You";

    turns.push({ speaker, text: turnNode.textContent ?? "" });
  }

  return turns;
}
