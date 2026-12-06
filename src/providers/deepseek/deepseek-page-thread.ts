// Reads the turns showing on the open DeepSeek page.
// The text comes from the page, not from the saved exchange log.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { collapsePageWords } from "@/providers/page-text.ts";

export async function getPageThread(page: ChromeTab): Promise<PageTurn[]> {
  const listedTurns = await page.evaluate(getDeepSeekTurns);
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

function getDeepSeekTurns(): ListedTurn[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turns: ListedTurn[] = [];
  const messages = document.querySelectorAll(".ds-message");
  var speaker = "";
  var turnWords = "";
  var answer: Element | null = null;

  for (const message of messages) {
    const parent = message.parentElement;

    if (parent != null && parent.closest(".ds-message") != null) continue;

    answer = null;

    for (const markdownNode of message.querySelectorAll(".ds-markdown")) {
      if (markdownNode.closest(".ds-think-content") != null) continue;

      const markdownParent = markdownNode.parentElement;

      if (
        markdownParent != null &&
        markdownParent.closest(".ds-markdown") != null
      ) {
        continue;
      }

      answer = markdownNode;
      break;
    }

    speaker = "You";
    turnWords = message.textContent ?? "";

    if (answer != null) {
      speaker = "DeepSeek";
      turnWords = answer.textContent ?? "";
    }

    turns.push({ speaker, text: turnWords });
  }

  return turns;
}
