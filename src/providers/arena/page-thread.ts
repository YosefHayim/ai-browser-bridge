// Reads the turns showing on the open Arena Chat page.
// The text comes from the page, not from the saved exchange log.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/page-thread.ts";
import { collapsePageWords } from "@/providers/page-text.ts";

export async function readPageThread(page: ChromeTab): Promise<PageTurn[]> {
  const listedTurns = await page.evaluate(readArenaTurns);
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

function readArenaTurns(): ListedTurn[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turns: ListedTurn[] = [];
  const nodes = document.querySelectorAll("ol .prose");
  var speaker = "";

  for (const node of nodes) {
    if (node.closest(".editor-content") != null) continue;
    if (node.closest("[role='dialog']") != null) continue;

    const parent = node.parentElement;

    if (parent != null && parent.closest(".prose") != null) continue;

    const box = node.getBoundingClientRect();

    const isBoxHidden = box.width < 1 || box.height < 1;

    if (isBoxHidden) continue;

    const isUser = node.closest(".self-end") != null;

    speaker = "Arena";

    if (isUser) speaker = "You";

    turns.push({ speaker, text: node.textContent ?? "" });
  }

  // The chat list is newest-first in the DOM. Callers expect the oldest turn first.
  turns.reverse();

  return turns;
}
