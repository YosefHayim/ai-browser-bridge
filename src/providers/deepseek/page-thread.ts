// Reads the turns showing on the open DeepSeek page.
// The text comes from the page, not from the saved exchange log.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/page-thread.ts";
import { collapsePageText } from "@/providers/page-text.ts";

export async function readPageThread(page: ChromeTab): Promise<PageTurn[]> {
  const rawTurns = await page.evaluate(readDeepSeekTurns);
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

function readDeepSeekTurns(): RawTurn[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turns: RawTurn[] = [];
  const messages = document.querySelectorAll(".ds-message");
  var speaker = "";
  var text = "";
  var answer: Element | null = null;

  for (const message of messages) {
    const parent = message.parentElement;

    if (parent != null && parent.closest(".ds-message") != null) continue;

    answer = null;

    for (const node of message.querySelectorAll(".ds-markdown")) {
      if (node.closest(".ds-think-content") != null) continue;

      const markdownParent = node.parentElement;

      if (
        markdownParent != null &&
        markdownParent.closest(".ds-markdown") != null
      ) {
        continue;
      }

      answer = node;
      break;
    }

    speaker = "You";
    text = message.textContent ?? "";

    if (answer != null) {
      speaker = "DeepSeek";
      text = answer.textContent ?? "";
    }

    turns.push({ speaker, text });
  }

  return turns;
}
