// Reads the turns showing on the open Perplexity page.
// The text comes from the page, not from the saved exchange log.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/page-thread.ts";
import { collapsePageText } from "@/providers/page-text.ts";

export async function readPageThread(page: ChromeTab): Promise<PageTurn[]> {
  const rawTurns = await page.evaluate(readPerplexityTurns);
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

function readPerplexityTurns(): RawTurn[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turns: RawTurn[] = [];
  const nodes = document.querySelectorAll("h1, .prose");
  const onThread = location.pathname.includes("/search/");
  var speaker = "";
  var ancestor: Element | null = null;

  for (const node of nodes) {
    const isUser = node.tagName == "H1";

    if (isUser && onThread == false) continue;

    ancestor = node.parentElement;

    if (isUser == false && node.closest("h1") != null) continue;

    if (
      isUser == false &&
      ancestor != null &&
      ancestor.closest(".prose") != null
    ) {
      continue;
    }

    speaker = "Perplexity";

    if (isUser) speaker = "You";

    turns.push({ speaker, text: node.textContent ?? "" });
  }

  return turns;
}
