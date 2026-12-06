// Reads the turns showing on the open Grok page.
// The text comes from the page, not from the saved exchange log.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { collapsePageWords } from "@/providers/page-text.ts";

export async function getPageThread(page: ChromeTab): Promise<PageTurn[]> {
  const listedTurns = await page.evaluate(getGrokTurns);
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

function getGrokTurns(): ListedTurn[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turns: ListedTurn[] = [];
  const messageNodes = document.querySelectorAll(
    '[data-testid="user-message"], [data-testid="assistant-message"]',
  );
  var speaker = "";
  var turnWords = "";
  var messageChildTestId = "";

  for (const messageNode of messageNodes) {
    const isUser = messageNode.getAttribute("data-testid") == "user-message";
    const footer = messageNode.nextElementSibling;

    if (isUser == false) {
      if (footer == null) continue;

      if (footer.getAttribute("data-testid") != "response-footer-actions") {
        continue;
      }
    }

    turnWords = "";

    // Skip the speaker heading and the action row. Those are not the turn.
    for (const messageChild of messageNode.children) {
      messageChildTestId = messageChild.getAttribute("data-testid") ?? "";

      if (messageChild.tagName == "H2") continue;
      if (messageChildTestId == "conversation-trace-slot") continue;
      if (messageChildTestId == "user-message-actions") continue;
      if (messageChildTestId == "response-footer-actions") continue;

      const hasTurnWords = turnWords.length > 0;

      if (hasTurnWords) turnWords += "\n";

      turnWords += messageChild.textContent ?? "";
    }

    speaker = "Grok";

    if (messageNode.getAttribute("data-testid") == "user-message")
      speaker = "You";

    turns.push({ speaker, text: turnWords });
  }

  return turns;
}
