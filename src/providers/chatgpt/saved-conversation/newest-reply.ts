// Reads where the newest prompt of a saved chat stands, and its answer's words.

import {
  isAnswerStillComing,
  isHiddenMessage,
  listBranchMessages,
  readMessageWording,
  readRole,
  readShownAnswerWords,
} from "./branch-messages.ts";
import { countShownImages, describeImageAnswer } from "./turns.ts";

// The newest reply on the shown branch: still on its way, or over with the
// words it shows. A finished reply that was only tool work has no words.
// no-prompt: ChatGPT saved the chat before its first prompt.
export type NewestReply =
  | { kind: "waiting"; prompt: string }
  | { kind: "done"; prompt: string; answer: string }
  | { kind: "no-prompt" };

// Reads where the newest prompt stands from the saved copy alone. Only the
// newest message says whether ChatGPT is still working, as in parseSavedTurns.
export function findNewestReply(
  conversationFields: Record<string, unknown>,
): NewestReply {
  const { newestPrompt, answerMessages } =
    findNewestExchange(conversationFields);

  if (newestPrompt == null) {
    return { kind: "no-prompt" };
  }

  const newestMessage = answerMessages.at(-1);
  const isWaiting = newestMessage == null || isAnswerStillComing(newestMessage);

  if (isWaiting) {
    return { kind: "waiting", prompt: newestPrompt };
  }

  return {
    kind: "done",
    prompt: newestPrompt,
    answer: joinAnswerWords(answerMessages),
  };
}

// The newest shown prompt and the messages ChatGPT saved after it.
function findNewestExchange(conversationFields: Record<string, unknown>) {
  let newestPrompt: string | undefined;
  let answerMessages: object[] = [];

  for (const message of listBranchMessages(conversationFields)) {
    const role = readRole(message);

    if (role == "system") {
      continue;
    }

    if (role == "user") {
      if (isHiddenMessage(message)) {
        continue;
      }

      newestPrompt = readMessageWording(message);
      answerMessages = [];

      continue;
    }

    answerMessages.push(message);
  }

  return { newestPrompt, answerMessages };
}

function joinAnswerWords(answerMessages: readonly object[]): string {
  const answerParts: string[] = [];
  let imageCount = 0;

  for (const message of answerMessages) {
    const answerPart = readShownAnswerWords(message);
    const hasAnswerPart = answerPart.length > 0;

    if (hasAnswerPart) {
      answerParts.push(answerPart);
    }

    imageCount += countShownImages(message);
  }

  const isImageOnlyAnswer = answerParts.length == 0 && imageCount > 0;

  if (isImageOnlyAnswer) {
    answerParts.push(describeImageAnswer(imageCount));
  }

  return answerParts.join("\n\n");
}
