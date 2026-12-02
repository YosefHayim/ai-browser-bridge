// Reads the turns showing on the open Grok page.
// The text comes from the page, not from the saved exchange log.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/page-thread.ts";
import { collapsePageText } from "@/providers/page-text.ts";

export async function readPageThread(page: ChromeTab): Promise<PageTurn[]> {
  const rawTurns = await page.evaluate(readGrokTurns);
  const turns: PageTurn[] = [];

  for (const turn of rawTurns) {
    const collapsedTurn = collapsePageText(turn.text);
    const isEmpty = collapsedTurn.length == 0;

    if (isEmpty) continue;

    turns.push({ speaker: turn.speaker, text: collapsedTurn });
  }

  return turns;
}

interface RawTurn {
  speaker: string;
  text: string;
}

function readGrokTurns(): RawTurn[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turns: RawTurn[] = [];
  const nodes = document.querySelectorAll(
    '[data-testid="user-message"], [data-testid="assistant-message"]',
  );
  var speaker = "";
  var text = "";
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

    text = "";

    // Skip the speaker heading and the action row. Those are not the turn.
    for (const child of node.children) {
      childTestId = child.getAttribute("data-testid") ?? "";

      if (child.tagName == "H2") continue;
      if (childTestId == "conversation-trace-slot") continue;
      if (childTestId == "user-message-actions") continue;
      if (childTestId == "response-footer-actions") continue;

      const hasTurnWords = text.length > 0;

      if (hasTurnWords) text += "\n";

      text += child.textContent ?? "";
    }

    speaker = "Grok";

    if (node.getAttribute("data-testid") == "user-message") speaker = "You";

    turns.push({ speaker, text });
  }

  return turns;
}
