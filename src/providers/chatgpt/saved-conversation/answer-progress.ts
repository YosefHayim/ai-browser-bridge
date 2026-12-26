// Asks ChatGPT's saved copy whether the newest answer of the open chat is over.

import { type ChromeTab, isNavigationError } from "@/browser/playwright-tab.ts";
import { parseConversationIdFromUrl } from "@/chat/remembered-conversation.ts";
import {
  type ChatGptAttempt,
  type ChatGptHttp,
  tryGetChatGpt,
} from "@/providers/chatgpt/chatgpt-api.ts";
import { unsavedConversationPrefix } from "@/providers/chatgpt/chatgpt-conversations.ts";
import { getConversationApiPath } from "@/providers/chatgpt/conversation-http.ts";
import { parseMessageFields } from "@/providers/chatgpt/message-fields.ts";
import { findNewestReply, type NewestReply } from "./newest-reply.ts";

// Where the newest answer of the open chat stands in ChatGPT's saved copy.
// over: the saved answer is finished. coming: the chat is not saved yet, or
// its answer is still on its way. unknown: the saved copy could not be read,
// so the page alone decides.
export type SavedAnswerProgress = "over" | "coming" | "unknown";

// The page can pause for over a second in the middle of an answer, so a quiet
// page alone does not prove the answer is over. The saved copy says so.
export async function getSavedAnswerProgress(
  page: ChromeTab,
): Promise<SavedAnswerProgress> {
  // The id is read from the path alone, so "?q=/c/<id>" names no chat.
  const conversationId = parseConversationIdFromUrl(
    new URL(page.url()).pathname,
  );

  // A page with no chat in its address has no saved copy to ask.
  if (conversationId == null) {
    return "unknown";
  }

  const isNotSavedYet = conversationId.startsWith(unsavedConversationPrefix);

  if (isNotSavedYet) {
    return "coming";
  }

  let attempt: ChatGptAttempt;

  try {
    attempt = await tryGetChatGpt(page, getConversationApiPath(conversationId));
  } catch (error: unknown) {
    // The tab moved on while the call ran, so the page is not quiet after all.
    if (isNavigationError(error)) {
      return "coming";
    }

    throw error;
  }

  switch (attempt.kind) {
    case "answered":
      return parseSavedAnswerProgress(attempt.http);
    case "session-failed":
    case "signed-out":
    case "unreachable":
      return "unknown";
  }
}

function parseSavedAnswerProgress(
  conversationHttp: ChatGptHttp,
): SavedAnswerProgress {
  // ChatGPT saves a new chat a moment after it starts the answer.
  const isNotSavedYet = conversationHttp.status == 404;

  if (isNotSavedYet) {
    return "coming";
  }

  const isSuccess =
    conversationHttp.status >= 200 && conversationHttp.status < 300;

  if (isSuccess == false) {
    return "unknown";
  }

  let newestReply: NewestReply;

  try {
    const conversationFields = parseMessageFields(
      conversationHttp.bodyText,
      "ChatGPT chat",
    );

    newestReply = findNewestReply(conversationFields);
  } catch {
    // A saved copy in a shape this code does not know leaves the page to decide.
    return "unknown";
  }

  switch (newestReply.kind) {
    case "done":
      return "over";
    case "waiting":
    case "no-prompt":
      return "coming";
  }
}
