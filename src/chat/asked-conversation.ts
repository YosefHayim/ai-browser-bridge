// Finds the chat a command names by its id, its address or its title.
// An id or an address is used as typed. A title is looked up in the site's list.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { findConversationId } from "@/providers/chatgpt/chatgpt-conversations.ts";
import { findSavedConversationId } from "@/providers/chatgpt/saved-conversation.ts";
import type { ChatSite } from "@/providers/sites/chat-site.ts";

// The shortest id is Gemini's, with 16 characters.
const shortestIdLength = 16;

export async function findAskedConversationId(
  provider: ChatSite,
  page: ChromeTab,
  idOrTitle: string,
): Promise<string> {
  if (provider.id == "chatgpt") {
    return await findSavedConversationId(page, idOrTitle);
  }

  const askedChat = idOrTitle.trim();

  if (isIdOrAddress(askedChat)) {
    return askedChat;
  }

  const listedConversations = await provider.listConversations(page);

  return findConversationId(listedConversations, askedChat);
}

// Ids and addresses are long, have no spaces and hold a digit.
// "3f9a1c77be20d451" is an id. "Bridge notes 2026" is a title.
function isIdOrAddress(askedChat: string): boolean {
  if (askedChat.length < shortestIdLength) {
    return false;
  }

  let hasDigit = false;

  for (const character of askedChat) {
    const isPlainCharacter = character > " " && character <= "~";

    if (isPlainCharacter == false) {
      return false;
    }

    if (character >= "0" && character <= "9") {
      hasDigit = true;
    }
  }

  return hasDigit;
}
