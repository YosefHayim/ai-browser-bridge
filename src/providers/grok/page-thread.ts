// Reads the turns showing on the open Grok page.
// The text comes from the page, not from the saved exchange log.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/page-thread.ts";
import { collapsePageWords } from "@/providers/page-text.ts";

export async function readPageThread(page: ChromeTab): Promise<PageTurn[]> {
  const listedTurns = await page.evaluate(readGrokTurns);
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

function readGrokTurns(): ListedTurn[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turns: ListedTurn[] = [];
  const nodes = document.querySelectorAll(
    '[data-testid="user-message"], [data-testid="assistant-message"]',
  );
  var speaker = "";
  var turnWords = "";
  var childTestId = "";

  for (const node of nodes) {
    const isUser = node.getAttribute("data-testid") == "user-message";
    const footer = node.nextElementSibling;

    if (isUser == false) {
      if (footer == null) continue;

      if (footer.getAttribute("data-testid") != "response-footer-actions") {
        continue;
      }
    }

    turnWords = "";

    // Skip the speaker heading and the action row. Those are not the turn.
    for (const child of node.children) {
      childTestId = child.getAttribute("data-testid") ?? "";

      if (child.tagName == "H2") continue;
      if (childTestId == "conversation-trace-slot") continue;
      if (childTestId == "user-message-actions") continue;
      if (childTestId == "response-footer-actions") continue;

      const hasTurnWords = turnWords.length > 0;

      if (hasTurnWords) turnWords += "\n";

      turnWords += child.textContent ?? "";
    }

    speaker = "Grok";

    if (node.getAttribute("data-testid") == "user-message") speaker = "You";

    turns.push({ speaker, text: turnWords });
  }

  return turns;
}
