// Reads the turns showing on the open ChatGPT page.
// The text comes from the page itself.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { type FailedReply, getFailedReply } from "./failed-reply.ts";

// Replying while ChatGPT still writes the answer, done once it has finished,
// failed when the page shows an error in place of the rest of the answer.
export type AnswerStatus = "replying" | "done" | "failed";

export interface PageTurn {
  speaker: string;
  text: string;
  status?: AnswerStatus;
  error?: string;
}

export async function getPageThread(page: ChromeTab): Promise<PageTurn[]> {
  const turns = await page.evaluate(getPageTurns);
  const failedReply = await getFailedReply(page, false);

  if (failedReply != null) addFailedReply(turns, failedReply);

  return turns;
}

// The failure belongs to the answer of the prompt it follows: a cut-off answer
// when ChatGPT wrote part of it, or an empty answer when it wrote nothing.
// The turns can end at an older prompt, as a saved copy does before it holds
// the failed one, so the failure marks an answer only after that same prompt.
export function addFailedReply(
  turns: PageTurn[],
  failedReply: FailedReply,
): void {
  let lastPromptIndex = -1;

  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const isPrompt = turns[index]?.speaker == "You";

    if (isPrompt) {
      lastPromptIndex = index;
      break;
    }
  }

  const lastPrompt = turns[lastPromptIndex];
  const answerTurn = turns[lastPromptIndex + 1];
  let lastPromptWords = "";

  if (lastPrompt != null) {
    // Runs of the spaces the page collapses: space, line breaks, tabs, form feed, vertical tab, no-break space.
    lastPromptWords = lastPrompt.text.replace(/[ \n\r\t\f\v\u00a0]+/g, " ");
    // One space at either end, which the page drops.
    lastPromptWords = lastPromptWords.replace(/^ | $/g, "");
  }

  const isFailedPrompt =
    lastPrompt != null && lastPromptWords == failedReply.prompt;
  const isAnswerStarted =
    isFailedPrompt && answerTurn != null && answerTurn.speaker == "ChatGPT";

  if (isAnswerStarted) {
    answerTurn.status = "failed";
    answerTurn.error = failedReply.message;
    return;
  }

  turns.push({
    speaker: "ChatGPT",
    text: "",
    status: "failed",
    error: failedReply.message,
  });
}

export function describePageThread(turns: readonly PageTurn[]): string {
  if (turns.length == 0) return "No thread on this page.\n";

  let printedThread = "";

  for (const turn of turns) {
    let turnWords = turn.text;
    const isFailed = turn.status == "failed";

    if (isFailed) {
      const failure = `(ChatGPT failed to reply: ${turn.error})`;
      const isAnswerEmpty = turnWords.length == 0;

      if (isAnswerEmpty) {
        turnWords = failure;
      } else {
        turnWords += `\n\n${failure}`;
      }
    }

    printedThread += `\n${turn.speaker}:\n\n${turnWords}\n`;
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
