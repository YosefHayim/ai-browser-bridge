// Reads the turns showing on the open ChatGPT page.
// The text comes from the page itself.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

// Replying while ChatGPT still writes the answer, done once it has finished.
export type AnswerStatus = "replying" | "done";

export interface PageTurn {
  speaker: string;
  text: string;
  status?: AnswerStatus;
}

export async function getPageThread(page: ChromeTab): Promise<PageTurn[]> {
  return await page.evaluate(getPageTurns);
}

export function describePageThread(turns: readonly PageTurn[]): string {
  if (turns.length == 0) return "No thread on this page.\n";

  var printedThread = "";

  for (const turn of turns) {
    printedThread += `\n${turn.speaker}:\n\n${turn.text}\n`;
  }

  return printedThread;
}

function getPageTurns(): PageTurn[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const turns: PageTurn[] = [];
  const units = document.querySelectorAll("[data-content-search-unit-key]");
  var speaker = "";
  var spacedWords = "";
  var collapsedWords = "";
  var wasPreviousSpace = false;
  var messageNode: Element | null = null;

  for (const unit of units) {
    const key = unit.getAttribute("data-content-search-unit-key") ?? "";

    speaker = "";
    if (key.endsWith(":user")) speaker = "You";
    if (key.endsWith(":assistant")) speaker = "ChatGPT";
    if (speaker.length == 0) continue;

    messageNode = null;

    if (speaker == "ChatGPT") {
      messageNode = unit.querySelector(
        '[data-markdown-text-style="assistant-message"]',
      );
    } else {
      messageNode = unit.querySelector("[data-thread-reading-passage]");
    }

    spacedWords = unit.textContent ?? "";

    if (messageNode != null) spacedWords = messageNode.textContent ?? "";

    // Collapsed DOM whitespace makes the same turn compare reliably.
    // "The\n  branch" becomes "The branch".
    collapsedWords = "";
    wasPreviousSpace = false;

    for (const character of spacedWords) {
      const space = " \n\r\t\f\v\u00a0".includes(character);

      if (space) {
        wasPreviousSpace = collapsedWords.length > 0;
        continue;
      }

      if (wasPreviousSpace) collapsedWords += " ";

      wasPreviousSpace = false;
      collapsedWords += character;
    }

    if (collapsedWords.startsWith("You said:")) {
      collapsedWords = collapsedWords.slice("You said:".length).trim();
    }

    if (collapsedWords.startsWith("ChatGPT said:")) {
      collapsedWords = collapsedWords.slice("ChatGPT said:".length).trim();
    }

    const isTurnBlank = collapsedWords.length == 0;

    if (isTurnBlank) continue;

    turns.push({ speaker, text: collapsedWords });
  }

  return turns;
}
