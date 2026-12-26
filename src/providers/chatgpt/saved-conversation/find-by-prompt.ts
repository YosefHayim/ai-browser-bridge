// Finds which saved chat is meant, and lists the prompts a saved chat shows.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { parseConversationIdFromUrl } from "@/chat/remembered-conversation.ts";
import {
  findConversationId,
  listConversations,
  parseExactConversationId,
  unsavedConversationPrefix,
} from "@/providers/chatgpt/chatgpt-conversations.ts";
import { parseStringField } from "@/providers/chatgpt/message-fields.ts";
import {
  isHiddenMessage,
  listBranchMessages,
  readRole,
} from "./branch-messages.ts";

// The ids of the prompts the page shows on the current branch. A detached ask
// compares them before and after sending to prove ChatGPT saved the new one.
export function listVisiblePromptIds(
  conversationFields: Record<string, unknown>,
): string[] {
  const promptIds: string[] = [];

  for (const message of listBranchMessages(conversationFields)) {
    const isVisiblePrompt =
      readRole(message) == "user" && isHiddenMessage(message) == false;

    if (isVisiblePrompt == false) {
      continue;
    }

    const promptId = parseStringField(Reflect.get(message, "id"));

    if (promptId != null) {
      promptIds.push(promptId);
    }
  }

  return promptIds;
}

export async function findSavedConversationId(
  page: ChromeTab,
  query: string | undefined,
): Promise<string> {
  const isQueryGiven = query != null && query.trim().length > 0;
  // A chat ChatGPT has not saved yet is in no sidebar, so its id stays as typed.
  const isUnsavedConversation =
    isQueryGiven && query.trim().startsWith(unsavedConversationPrefix);

  if (isUnsavedConversation) {
    return query.trim();
  }

  if (isQueryGiven) {
    const exactConversationId = parseExactConversationId(query);

    if (exactConversationId != null) {
      return exactConversationId;
    }

    return findConversationId(await listConversations(page), query);
  }

  const openConversationId = parseConversationIdFromUrl(page.url());

  if (openConversationId == null) {
    throw new Error("Open a conversation or pass its id.");
  }

  return openConversationId;
}
