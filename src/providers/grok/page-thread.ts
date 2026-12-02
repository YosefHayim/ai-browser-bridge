// Reads the turns showing on the open Grok page.
// The text comes from the page, not from the saved exchange log.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/page-thread.ts";
import { collapsePageText } from "@/providers/page-text.ts";

export async function readPageThread(page: ChromeTab): Promise<PageTurn[]> {
  const rawTurns = await page.evaluate(readGrokTurns);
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

function readGrokTurns(): RawTurn[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turns: RawTurn[] = [];
  const nodes = document.querySelectorAll('[class*="message-bubble"]');
  var speaker = "";
  var marker = "";
  var ancestor: Element | null = null;

  for (const node of nodes) {
    ancestor = node.parentElement;

    if (
      ancestor != null &&
      ancestor.closest('[class*="message-bubble"]') != null
    ) {
      continue;
    }

    marker = `${String(node.className)} ${node.getAttribute("data-testid") ?? ""}`;
    speaker = "Grok";

    if (marker.toLowerCase().includes("user")) speaker = "You";

    turns.push({ speaker, text: node.textContent ?? "" });
  }

  return turns;
}
