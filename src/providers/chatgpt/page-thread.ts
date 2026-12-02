// Reads the turns showing on the open ChatGPT page.
// The text comes from the page, not from the saved exchange log.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export interface PageTurn {
  speaker: string;
  text: string;
}

export async function readPageThread(page: ChromeTab): Promise<PageTurn[]> {
  return await page.evaluate(readPageTurns);
}

export function formatPageThread(turns: readonly PageTurn[]): string {
  if (turns.length == 0) return "No thread on this page.\n";

  var printedThread = "";

  for (const turn of turns) {
    printedThread += `\n${turn.speaker}:\n\n${turn.text}\n`;
  }

  return printedThread;
}

function readPageTurns(): PageTurn[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turns: PageTurn[] = [];
  const units = document.querySelectorAll("[data-content-search-unit-key]");
  var speaker = "";
  var spacedWords = "";
  var collapsedWords = "";
  var previousWasSpace = false;
  var node: Element | null = null;

  for (const unit of units) {
    const key = unit.getAttribute("data-content-search-unit-key") ?? "";

    speaker = "";
    if (key.endsWith(":user")) speaker = "You";
    if (key.endsWith(":assistant")) speaker = "ChatGPT";
    if (speaker.length == 0) continue;

    node = null;

    if (speaker == "ChatGPT") {
      node = unit.querySelector(
        '[data-markdown-text-style="assistant-message"]',
      );
    } else {
      node = unit.querySelector("[data-thread-reading-passage]");
    }

    spacedWords = unit.textContent ?? "";

    if (node != null) spacedWords = node.textContent ?? "";

    // Collapsed DOM whitespace makes the same turn compare reliably.
    // "The\n  branch" becomes "The branch".
    collapsedWords = "";
    previousWasSpace = false;

    for (const character of spacedWords) {
      const space = " \n\r\t\f\v\u00a0".includes(character);

      if (space) {
        previousWasSpace = collapsedWords.length > 0;
        continue;
      }

      if (previousWasSpace) collapsedWords += " ";

      previousWasSpace = false;
      collapsedWords += character;
    }

    if (collapsedWords.startsWith("You said:")) {
      collapsedWords = collapsedWords.slice("You said:".length).trim();
    }

    if (collapsedWords.startsWith("ChatGPT said:")) {
      collapsedWords = collapsedWords.slice("ChatGPT said:".length).trim();
    }

    if (collapsedWords.length == 0) continue;

    turns.push({ speaker, text: collapsedWords });
  }

  return turns;
}
