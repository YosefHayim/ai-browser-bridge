// Reads the turns showing on the open Duck.ai page.
// The text comes from the page itself.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import {
  getAnswerWordsFromPage,
  tidyAnswerWords,
} from "@/providers/shared-page/answer-words-reader.ts";

export async function getPageThread(page: ChromeTab): Promise<PageTurn[]> {
  const listedTurns = await getAnswerWordsFromPage(page, getDuckTurns);
  const turns: PageTurn[] = [];

  for (const turn of listedTurns) {
    const tidyTurn = tidyAnswerWords(turn.text);
    const isEmpty = tidyTurn.length == 0;

    if (isEmpty) {
      continue;
    }

    turns.push({ speaker: turn.speaker, text: tidyTurn });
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
  let speaker = "";

  for (const turnNode of turnNodes) {
    const parent = turnNode.parentElement;

    if (parent != null && parent.closest(".space-y-4") != null) {
      continue;
    }

    const isUser = turnNode.closest("[data-testid='user-message']") != null;

    speaker = "Duck.ai";

    if (isUser) {
      speaker = "You";
    }

    turns.push({ speaker, text: window.bridgeReadAnswerWords(turnNode) });
  }

  return turns;
}
