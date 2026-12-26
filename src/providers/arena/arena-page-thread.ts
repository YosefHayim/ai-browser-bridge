// Reads the turns showing on the open Arena Chat page.
// The text comes from the page itself.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import {
  getAnswerWordsFromPage,
  tidyAnswerWords,
} from "@/providers/shared-page/answer-words-reader.ts";

export async function getPageThread(page: ChromeTab): Promise<PageTurn[]> {
  const listedTurns = await getAnswerWordsFromPage(page, getArenaTurns);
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

function getArenaTurns(): ListedTurn[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turns: ListedTurn[] = [];
  const proseNodes = document.querySelectorAll(".prose");
  let speaker = "";

  for (const proseNode of proseNodes) {
    if (proseNode.closest(".editor-content") != null) {
      continue;
    }

    if (proseNode.closest("[role='dialog']") != null) {
      continue;
    }

    const parent = proseNode.parentElement;

    if (parent != null && parent.closest(".prose") != null) {
      continue;
    }

    const proseBounds = proseNode.getBoundingClientRect();

    const isBoxHidden = proseBounds.width < 1 || proseBounds.height < 1;

    if (isBoxHidden) {
      continue;
    }

    const isUser =
      proseNode.closest(".self-end") != null ||
      proseNode.closest(".items-end") != null;

    speaker = "Arena";

    if (isUser) {
      speaker = "You";
    }

    turns.push({ speaker, text: window.bridgeReadAnswerWords(proseNode) });
  }

  // The chat list is newest-first in the DOM. Callers expect the oldest turn first.
  turns.reverse();

  return turns;
}
