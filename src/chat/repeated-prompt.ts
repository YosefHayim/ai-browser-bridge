// Stops a prompt that mostly repeats text already in the ChatGPT thread.
// A short quote still goes through, and the prompt is never rewritten.

import type { ExchangeLine } from "@/chat/exchange-log.ts";
import { getExchanges } from "@/chat/exchange-log.ts";
import { isWhitespaceCharacter } from "@/common/text-characters.ts";

const shortQuoteLength = 240;
const minimumRepeatedTurn = 40;

export async function refuseRepeatedPrompt(
  repoRoot: string,
  conversationId: string | undefined,
  prompt: string,
): Promise<void> {
  if (conversationId == null) return;

  const exchanges = await getExchanges(repoRoot);
  const earlierTurns = listConversationMessages(exchanges, conversationId);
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

function listConversationMessages(
  exchanges: ExchangeLine[],
  conversationId: string,
): string[] {
  const turnIds = new Set<string>();

  for (const exchange of exchanges) {
    if (exchange.conversationId == conversationId) turnIds.add(exchange.turnId);
  }

  const messages: string[] = [];

  for (const exchange of exchanges) {
    if (exchange.conversationId == conversationId) {
      messages.push(exchange.text);
      continue;
    }

    if (exchange.conversationId != null) continue;
    if (turnIds.has(exchange.turnId) == false) continue;

    messages.push(exchange.text);
  }

  return messages;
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
