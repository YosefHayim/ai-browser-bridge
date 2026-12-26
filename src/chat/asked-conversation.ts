// Finds the chat a command names by its id, its address or its title.
// A title is looked up in the site's chat list.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { isExactConversationId } from "@/providers/chatgpt/chatgpt-conversations.ts";
import { findSavedConversationId } from "@/providers/chatgpt/saved-conversation/find-by-prompt.ts";
import type {
  ChatSite,
  SidebarConversation,
} from "@/providers/sites/chat-site.ts";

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
  const isWebAddress =
    askedChat.startsWith("https://") || askedChat.startsWith("http://");

  if (isWebAddress || isExactConversationId(askedChat)) {
    return askedChat;
  }

  const listedConversations = await provider.listConversations(page);

  if (listedConversations.length == 0) {
    await requireSignIn(provider, page);
  }

  const namedConversation = findNamedConversation(
    listedConversations,
    askedChat,
  );

  if (namedConversation != null) {
    return namedConversation.id;
  }

  // An id can be missing from the list, which shows only the newest chats.
  if (looksLikeId(askedChat)) {
    return askedChat;
  }

  throw new Error(`No conversation matches "${askedChat}".`);
}

// The whole id or title wins. A part of a title counts only when one chat has it.
function findNamedConversation(
  conversations: readonly SidebarConversation[],
  askedChat: string,
): SidebarConversation | undefined {
  const askedWords = askedChat.toLocaleLowerCase();
  const exactMatches = conversations.filter(function isExact(conversation) {
    const title = conversation.title.toLocaleLowerCase();

    return conversation.id == askedChat || title == askedWords;
  });

  if (exactMatches.length == 1) {
    return exactMatches[0];
  }

  const closeMatches = conversations.filter(function hasWords(conversation) {
    return conversation.title.toLocaleLowerCase().includes(askedWords);
  });

  if (closeMatches.length > 1) {
    const matchLines = closeMatches.map(function describe(conversation) {
      return `${conversation.id} ${conversation.title}`;
    });

    throw new Error(
      `Several conversations match "${askedChat}". Pass an id.\n${matchLines.join("\n")}`,
    );
  }

  return closeMatches[0];
}

// A signed-out page lists no chats, so "no such title" would mislead.
async function requireSignIn(
  provider: ChatSite,
  page: ChromeTab,
): Promise<void> {
  const isSignedIn = await provider.isSignedIn(page);

  if (isSignedIn == false) {
    throw new Error(
      `${provider.label} is not signed in. Sign in once in the bridge Chrome.`,
    );
  }
}

// Ids are long, have no spaces and hold a digit.
// "3f9a1c77be20d451" is an id. "Bridge notes 2026" is a title.
function looksLikeId(askedChat: string): boolean {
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
