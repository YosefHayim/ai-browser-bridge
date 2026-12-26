// Reads a ChatGPT conversation from ChatGPT's saved copy instead of the page.
// The saved copy keeps the markdown, so headings and lists survive, and one request reads it all.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  addFailedReply,
  type PageTurn,
} from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { getConversationFields } from "@/providers/chatgpt/conversation-http.ts";
import { getFailedReply } from "@/providers/chatgpt/failed-reply.ts";
import { isImageAssetPart } from "@/providers/chatgpt/message-fields.ts";
import {
  isAnswerStillComing,
  isHiddenMessage,
  listBranchMessages,
  readMessageWording,
  readRole,
  readShownAnswerWords,
} from "./branch-messages.ts";

interface GatheredAnswer {
  parts: string[];
  imageCount: number;
  isReplying: boolean;
}

// The saved copy does not keep a failed reply, so the open tab of this
// conversation, when the caller found one, adds the error it shows.
export async function getSavedThread(
  page: ChromeTab,
  conversationId: string,
  chatTab: ChromeTab | null,
): Promise<PageTurn[]> {
  const conversationFields = await getConversationFields(
    page,
    conversationId,
    "thread",
  );
  const turns = parseSavedTurns(conversationFields);

  if (chatTab == null) {
    return turns;
  }

  const failedReply = await getFailedReply(chatTab, false);

  if (failedReply != null) {
    addFailedReply(turns, failedReply);
  }

  return turns;
}

export function requireLastAnswer(
  turns: readonly PageTurn[],
  siteLabel: string,
): PageTurn {
  const lastTurn = turns.at(-1);
  const isAnswerMissing = lastTurn == null || lastTurn.speaker == "You";

  if (isAnswerMissing) {
    throw new Error(`${siteLabel} has not answered the last prompt yet.`);
  }

  const isFailed = lastTurn.status == "failed";

  if (isFailed) {
    throw new Error(`${siteLabel} failed to reply: ${lastTurn.error}`);
  }

  return lastTurn;
}

// ChatGPT saves one answer as several messages: tool calls, hidden thinking,
// and sometimes a long answer split in two. Those messages become one turn.
// A hidden message adds no words whoever wrote it: a long answer can end with a
// hidden copy of its own second half, which the page never shows.
export function parseSavedTurns(
  conversationFields: Record<string, unknown>,
): PageTurn[] {
  const turns: PageTurn[] = [];
  let openAnswer: GatheredAnswer | undefined;

  for (const message of listBranchMessages(conversationFields)) {
    const role = readRole(message);
    const isHidden = isHiddenMessage(message);

    if (role == "system") {
      continue;
    }

    if (role == "user" && isHidden) {
      continue;
    }

    if (role == "user") {
      closeAnswerBeforePrompt(turns, openAnswer);
      openAnswer = undefined;
      addPromptTurn(turns, message);

      continue;
    }

    if (openAnswer == null) {
      openAnswer = { parts: [], imageCount: 0, isReplying: false };
    }

    addMessageToAnswer(openAnswer, message);
  }

  addAnswerTurn(turns, openAnswer);

  return turns;
}

// A newer prompt means the answer before it is over, whatever it ended on.
function closeAnswerBeforePrompt(
  turns: PageTurn[],
  openAnswer: GatheredAnswer | undefined,
): void {
  if (openAnswer != null) {
    openAnswer.isReplying = false;
  }

  addAnswerTurn(turns, openAnswer);
}

function addPromptTurn(turns: PageTurn[], message: object): void {
  const prompt = readMessageWording(message);
  const hasPrompt = prompt.length > 0;

  if (hasPrompt) {
    turns.push({ speaker: "You", text: prompt });
  }
}

function addMessageToAnswer(openAnswer: GatheredAnswer, message: object): void {
  // Only the newest message counts: a finished answer can still hold an
  // older tool call that ChatGPT left marked in progress.
  openAnswer.isReplying = isAnswerStillComing(message);

  // A hidden message still says whether ChatGPT is working, but its words stay out.
  const answerPart = readShownAnswerWords(message);
  const hasAnswerPart = answerPart.length > 0;

  if (hasAnswerPart) {
    openAnswer.parts.push(answerPart);
  }

  openAnswer.imageCount += countShownImages(message);
}

function addAnswerTurn(
  turns: PageTurn[],
  openAnswer: GatheredAnswer | undefined,
): void {
  if (openAnswer == null) {
    return;
  }

  const isAnswerEmpty = openAnswer.parts.length == 0;
  const hasImages = openAnswer.imageCount > 0;

  // A finished answer with no words and no image was only tool work, so nothing shows.
  if (isAnswerEmpty && hasImages == false && openAnswer.isReplying == false) {
    return;
  }

  const answerParts = [...openAnswer.parts];

  // An image answer often has no words, so it names its images instead.
  if (isAnswerEmpty && hasImages) {
    answerParts.push(describeImageAnswer(openAnswer.imageCount));
  }

  const answerTurn: PageTurn = {
    speaker: "ChatGPT",
    text: answerParts.join("\n\n"),
    status: "done",
  };

  if (openAnswer.isReplying) {
    answerTurn.status = "replying";
  }

  turns.push(answerTurn);
}

// The images ChatGPT made in this message. A prompt's own pictures and a
// hidden message's parts are not part of the answer.
export function countShownImages(message: object): number {
  const isAnswerMessage =
    readRole(message) != "user" && isHiddenMessage(message) == false;

  if (isAnswerMessage == false) {
    return 0;
  }

  const messageWording: unknown = Reflect.get(message, "content");

  if (typeof messageWording != "object" || messageWording == null) {
    return 0;
  }

  const parts: unknown = Reflect.get(messageWording, "parts");

  if (Array.isArray(parts) == false) {
    return 0;
  }

  const filteringImageParts = parts.filter(isImageAssetPart);

  return filteringImageParts.length;
}

// Stands in for the words of an answer that is only images. The images
// themselves are saved with bridge download.
export function describeImageAnswer(imageCount: number): string {
  if (imageCount == 1) {
    return "[1 image]";
  }

  return `[${imageCount} images]`;
}
