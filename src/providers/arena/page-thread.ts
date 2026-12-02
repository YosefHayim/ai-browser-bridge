// Reads the turns showing on the open Arena Direct page.
// The text comes from the page, not from the saved exchange log.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/page-thread.ts";
import { collapsePageText } from "@/providers/page-text.ts";

export async function readPageThread(page: ChromeTab): Promise<PageTurn[]> {
  const rawTurns = await page.evaluate(readArenaTurns);
  const turns: PageTurn[] = [];

  for (const turn of rawTurns) {
    const text = collapsePageText(turn.text);
    const isEmpty = text.length == 0;

    if (isEmpty) continue;

    turns.push({ speaker: turn.speaker, text });
  }

  return turns;
}

interface RawTurn {
  speaker: string;
  text: string;
}

function readArenaTurns(): RawTurn[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turns: RawTurn[] = [];
  const nodes = document.querySelectorAll(
    ".self-end .prose, div.rounded-xl .prose",
  );
  var speaker = "";

  for (const node of nodes) {
    const parent = node.parentElement;

    if (parent != null && parent.closest(".prose") != null) continue;

    const isUser = node.closest(".self-end") != null;

    speaker = "Arena";

    if (isUser) speaker = "You";

    turns.push({ speaker, text: node.textContent ?? "" });
  }

  return turns;
}
