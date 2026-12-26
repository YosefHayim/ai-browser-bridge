// The answer to a Dot task: every Dot message that came after ours.

import type { DotRoomMessage } from "@/providers/chatgpt/dot-room.ts";

export const largestAnswerBytes = 1024 * 1024;
// A saved answer with more of either is not loaded again, so none is made.
export const largestChoiceCount = 10;
export const largestMessageCount = 1_000;

export interface DotAnswer {
  words: string;
  choices: string[];
  // Every Dot message that made up the answer.
  messageIds: string[];
  // True when the answer was cut at the size limit.
  wasCut: boolean;
  pageUrl: string;
}

// The chips are the last message's. The words are cut at the size limit.
export function createAnswer(
  dotMessages: readonly DotRoomMessage[],
  pageUrl: string,
): DotAnswer {
  const messageWords: string[] = [];
  const messageIds: string[] = [];

  for (const dotMessage of dotMessages) {
    if (messageIds.length < largestMessageCount) {
      messageIds.push(dotMessage.id);
    }

    const hasWords = dotMessage.words.trim().length > 0;

    if (hasWords) {
      messageWords.push(dotMessage.words);
    }
  }

  const joinedWords = messageWords.join("\n\n");
  const lastMessage = dotMessages[dotMessages.length - 1];
  let choices: string[] = [];

  if (lastMessage != null) {
    choices = lastMessage.choices.slice(0, largestChoiceCount);
  }

  const wordBytes = Buffer.byteLength(joinedWords);
  const isAnswerTooLarge = wordBytes > largestAnswerBytes;

  if (isAnswerTooLarge == false) {
    return { words: joinedWords, choices, messageIds, wasCut: false, pageUrl };
  }

  // Matches the broken character a cut can leave at the end of the words.
  const brokenEndPattern = /�+$/;
  const cutWords = Buffer.from(joinedWords)
    .subarray(0, largestAnswerBytes)
    .toString("utf8")
    .replace(brokenEndPattern, "");

  return { words: cutWords, choices, messageIds, wasCut: true, pageUrl };
}
