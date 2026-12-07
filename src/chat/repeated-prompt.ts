// Stops a prompt that mostly repeats text already in the open thread.
// A short quote still goes through, and the prompt is never rewritten.

import { isWhitespaceCharacter } from "@/common/text-characters.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";

const shortQuoteLength = 240;
const minimumRepeatedTurn = 40;

export function refuseRepeatedPrompt(
  prompt: string,
  openTurns: readonly PageTurn[],
): void {
  const earlierTurns: string[] = [];

  for (const turn of openTurns) earlierTurns.push(turn.text);

  const repeats = isPromptRepeated(prompt, earlierTurns);

  if (repeats == false) return;

  throw new Error(
    "This prompt repeats the conversation. Send only the new instruction.",
  );
}

export function isPromptRepeated(
  prompt: string,
  earlierTurns: string[],
): boolean {
  const collapsedPrompt = collapseSpaces(prompt);

  if (collapsedPrompt.length <= shortQuoteLength) return false;

  let covered = 0;

  for (const turn of earlierTurns) {
    const collapsedTurn = collapseSpaces(turn);

    if (collapsedTurn.length < minimumRepeatedTurn) continue;
    if (collapsedPrompt.includes(collapsedTurn) == false) continue;

    covered += collapsedTurn.length;
  }

  if (covered > collapsedPrompt.length) covered = collapsedPrompt.length;

  return covered * 2 >= collapsedPrompt.length;
}

// Turns any run of spaces into one space, and drops spaces at the ends.
// "The  branch\nis ahead" becomes "The branch is ahead".
function collapseSpaces(spacedWords: string): string {
  const words: string[] = [];
  let word = "";

  for (const character of spacedWords) {
    if (isWhitespaceCharacter(character)) {
      if (word.length == 0) continue;

      words.push(word);
      word = "";
      continue;
    }

    word += character;
  }

  if (word.length > 0) words.push(word);

  return words.join(" ");
}
