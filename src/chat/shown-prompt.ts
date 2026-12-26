// Checks that the page shows the prompt the bridge just sent, so a reply from
// another conversation is never accepted as the answer.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  isWhitespaceCharacter,
  removeSpaces,
} from "@/common/text-characters.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";

export interface ThreadReader {
  getThread(page: ChromeTab): Promise<PageTurn[]>;
}

export async function requirePromptOnPage(
  provider: ThreadReader,
  page: ChromeTab,
  prompt: string,
): Promise<void> {
  const turns = await provider.getThread(page);

  for (const turn of turns) {
    if (turn.speaker != "You") {
      continue;
    }

    const isSentPrompt = isPromptShown(turn.text, prompt);

    if (isSentPrompt) {
      return;
    }
  }

  throw new Error(
    "This reply is from another conversation. Nothing was accepted.",
  );
}

// Pages add words around the prompt, such as "You said" before it or
// "Show more" after it, and may join its lines with no space. Perplexity shows
// the prompt as a formatted list, so "1. " and "- " at a line start are gone.
// Claude and Perplexity show "**bold**" as bold words and "### Title" as a
// heading, so those marks are gone too. Both sides lose the same marks.
// Every prompt line must still show, in the order it was sent.
export function isPromptShown(shownTurn: string, prompt: string): boolean {
  const shownWords = removeSpaces(dropFormattingMarks(shownTurn));
  let searchFrom = 0;
  let checkedLineCount = 0;

  for (const promptLine of prompt.split("\n")) {
    const lineWords = removeSpaces(
      dropFormattingMarks(dropListMarker(promptLine)),
    );
    const isBlankLine = lineWords.length == 0;

    if (isBlankLine) {
      continue;
    }

    const lineStart = shownWords.indexOf(lineWords, searchFrom);
    const isLineShown = lineStart != -1;

    if (isLineShown == false) {
      return false;
    }

    searchFrom = lineStart + lineWords.length;
    checkedLineCount += 1;
  }

  // A prompt with no words to look for proves nothing about the page.
  const hasCheckedLine = checkedLineCount > 0;

  return hasCheckedLine;
}

// Drops the marks a page turns into formatting: "*" and "_" for bold and
// italic, "`" for code, "#" for a heading, "~" for strike-through.
// "**The chain** (English)" becomes "The chain (English)".
function dropFormattingMarks(words: string): string {
  let plainWords = "";

  for (const character of words) {
    const isFormattingMark = "*_`#~".includes(character);

    if (isFormattingMark) {
      continue;
    }

    plainWords += character;
  }

  return plainWords;
}

// Drops the list marker a formatted page hides at the start of a line:
// a number with "." or ")" as in "1. " and "2) ", or a "-", "*" or "+" bullet.
// "1. What year?" becomes "What year?". "2024 was a year" stays as it is.
function dropListMarker(promptLine: string): string {
  const words = promptLine.trimStart();
  let markerEnd = 0;

  while (markerEnd < words.length && isDigit(words[markerEnd] ?? "")) {
    markerEnd += 1;
  }

  const hasNumber = markerEnd > 0;
  const marker = words[markerEnd] ?? "";

  if (hasNumber) {
    const isNumberMarker = marker == "." || marker == ")";

    if (isNumberMarker == false) {
      return promptLine;
    }
  } else {
    const isBulletMarker = marker == "-" || marker == "*" || marker == "+";

    if (isBulletMarker == false) {
      return promptLine;
    }
  }

  const afterMarker = words[markerEnd + 1] ?? "";
  const isMarkerFollowedBySpace = isWhitespaceCharacter(afterMarker);

  if (isMarkerFollowedBySpace == false) {
    return promptLine;
  }

  return words.slice(markerEnd + 1);
}

function isDigit(character: string): boolean {
  return character >= "0" && character <= "9";
}
