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
// Every wording of the prompt must still show, in the order it was sent.
export function isPromptShown(shownTurn: string, prompt: string): boolean {
  const promptWordings = listPromptWordings(prompt);
  const shownWords = getComparedWords(shownTurn);
  let searchFrom = 0;

  if (promptWordings.length == 0) {
    return areMarksShown(shownTurn, prompt);
  }

  for (const wording of promptWordings) {
    const wordingStart = shownWords.indexOf(wording, searchFrom);

    if (wordingStart == -1) {
      return false;
    }

    searchFrom = wordingStart + wording.length;
  }

  return true;
}

// A prompt such as "---" has no words, so its marks must show as they were sent.
function areMarksShown(shownTurn: string, prompt: string): boolean {
  const promptMarks = removeSpaces(prompt);

  // An empty prompt proves nothing about the page.
  if (promptMarks.length == 0) {
    return false;
  }

  return removeSpaces(shownTurn).includes(promptMarks);
}

// The words that must show on the page: each prompt line, without the parts
// that a formatted page hides. A line with a link gives one wording before the
// link's address and one after it.
function listPromptWordings(prompt: string): string[] {
  const promptWordings: string[] = [];

  for (const promptLine of prompt.split("\n")) {
    const unquotedLine = dropQuoteMarks(promptLine);

    if (isLayoutLine(unquotedLine)) {
      continue;
    }

    const lineWithoutMarker = dropListMarker(unquotedLine);
    const lineWords = dropCheckbox(lineWithoutMarker);

    for (const wordsAroundAddress of splitAtLinkAddresses(lineWords)) {
      const wording = getComparedWords(wordsAroundAddress);

      if (wording.length > 0) {
        promptWordings.push(wording);
      }
    }
  }

  return promptWordings;
}

function getComparedWords(words: string): string {
  // Duck.ai shows "https://example.com" as "example.com".
  const wordsWithoutScheme = words
    .replaceAll("https://", "")
    .replaceAll("http://", "");
  const plainWords = dropFormattingMarks(wordsWithoutScheme);

  return removeSpaces(plainWords);
}

// A divider "---", a table border "|---|:-:|", or the start of a code block.
// Pages hide the first two, and Grok shows "```ts" as "```typescript".
function isLayoutLine(promptLine: string): boolean {
  const line = promptLine.trim();

  if (line.startsWith("```")) {
    const languageName = line.slice(3);

    return languageName.includes("`") == false;
  }

  for (const character of line) {
    if ("-=|: ".includes(character) == false) {
      return false;
    }
  }

  return true;
}

// "> > A quote" becomes "A quote".
function dropQuoteMarks(promptLine: string): string {
  let words = promptLine.trimStart();

  while (words.startsWith(">")) {
    words = words.slice(1).trimStart();
  }

  return words;
}

// "[x] Done" and "[ ] Open" become "Done" and "Open".
function dropCheckbox(lineWords: string): string {
  const words = lineWords.trimStart();

  for (const checkbox of ["[ ] ", "[x] ", "[X] "]) {
    if (words.startsWith(checkbox)) {
      return words.slice(checkbox.length);
    }
  }

  return words;
}

// Pages show "[the plan](https://example.com) today" as "the plan today", so
// this gives "[the plan" and " today". "A ![map](https://example.com) here"
// gives "A " and " here", because Arena draws an image without its words.
function splitAtLinkAddresses(lineWords: string): string[] {
  const [wordsBeforeImage = "", ...imageStarts] = lineWords.split("![");
  const wordsAroundAddresses = splitAtLinks(wordsBeforeImage);

  for (const imageStart of imageStarts) {
    const [imageWords = "", ...wordsAfterImage] = splitAtLinks(imageStart);

    // Without an address it is no image, such as "if (![1, 2].includes(day))".
    if (wordsAfterImage.length == 0) {
      wordsAroundAddresses.push(imageWords);
    }

    wordsAroundAddresses.push(...wordsAfterImage);
  }

  return wordsAroundAddresses;
}

function splitAtLinks(words: string): string[] {
  const [wordsBeforeLink = "", ...linkEndings] = words.split("](");
  const wordsAfterLinks = linkEndings.map(dropLinkAddress);

  return [wordsBeforeLink, ...wordsAfterLinks];
}

// "https://example.com/Foo_(bar)) today" becomes " today". An address can hold
// brackets of its own, so the link ends at the first ")" that closes none.
function dropLinkAddress(linkEnding: string): string {
  const characters = [...linkEnding];
  let openBracketCount = 0;

  for (const [position, character] of characters.entries()) {
    if (character == "(") {
      openBracketCount += 1;
    }

    if (character == ")" && openBracketCount == 0) {
      return characters.slice(position + 1).join("");
    }

    if (character == ")") {
      openBracketCount -= 1;
    }
  }

  return linkEnding;
}

// Drops the marks a page turns into formatting: "*" and "_" for bold and
// italic, "`" for code, "#" for a heading, "~" for strike-through, "|" for a
// table, ">" for a quote, "[" and "]" for a link, "<" and ">" around an
// address, "\" before a plain mark.
// "**The chain** (English)" becomes "The chain (English)".
function dropFormattingMarks(words: string): string {
  let plainWords = "";

  for (const character of words) {
    const isFormattingMark = "*_`#~|<>[]\\".includes(character);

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
