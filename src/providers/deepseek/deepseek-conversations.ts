// Lists DeepSeek chats from the sidebar and opens one by id or title.
// A new chat opens https://chat.deepseek.com/, and a title continues only when one chat matches.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { SidebarConversation } from "@/providers/chat-site.ts";
import {
  openChatAddress,
  pickPathSegment,
} from "@/providers/conversation-url.ts";
import { collapsePageWords } from "@/providers/page-text.ts";
import { rankConversations } from "@/providers/rank-conversation-titles.ts";

const DEEPSEEK_ORIGIN = "https://chat.deepseek.com";
const NEW_CHAT_URL = "https://chat.deepseek.com/";
const CONVERSATION_MARKER = "/a/chat/s/";

export async function listConversations(
  page: ChromeTab,
  query?: string,
): Promise<SidebarConversation[]> {
  const links = await page.evaluate(getSidebarLinks);
  const conversations: SidebarConversation[] = [];

  for (const link of links) {
    const conversation = conversationFromDeepSeekLink(link.href, link.title);

    if (conversation == null) continue;

    conversations.push(conversation);
  }

  return rankConversations(conversations, query);
}

export async function openConversation(
  page: ChromeTab,
  conversationId?: string,
  startNew = false,
): Promise<void> {
  const isNewChat = startNew;

  if (isNewChat) {
    await openChatAddress(page, NEW_CHAT_URL);
    return;
  }

  const hasConversationId = conversationId != null && conversationId.length > 0;

  if (hasConversationId) {
    const fromUrl = pickDeepSeekConversationId(conversationId);
    let chatId = conversationId;

    if (fromUrl != null) chatId = fromUrl;

    const address = `${DEEPSEEK_ORIGIN}/a/chat/s/${encodeURIComponent(chatId)}`;

    await openChatAddress(page, address);
    return;
  }

  const openId = pickDeepSeekConversationId(page.url());

  if (openId != null) return;

  await openChatAddress(page, NEW_CHAT_URL);
}

export function conversationFromDeepSeekLink(
  href: string,
  sidebarTitle: string,
): SidebarConversation | undefined {
  const fromUrl = pickDeepSeekConversationId(href);

  if (fromUrl == null) return undefined;

  const title = collapsePageWords(sidebarTitle);
  const isTitleMissing = title.length == 0;

  if (isTitleMissing) return undefined;

  return {
    id: fromUrl,
    title,
    href: new URL(href, DEEPSEEK_ORIGIN).toString(),
  };
}

export function pickDeepSeekConversationId(
  conversationUrl: string,
): string | undefined {
  return pickPathSegment(conversationUrl, CONVERSATION_MARKER);
}

interface SidebarLink {
  href: string;
  title: string;
}

function getSidebarLinks(): SidebarLink[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const links: SidebarLink[] = [];
  const chatLinks = document.querySelectorAll('a[href*="/a/chat/s/"]');

  for (const chatLink of chatLinks) {
    const href = chatLink.getAttribute("href") ?? "";
    const title = chatLink.textContent ?? "";

    const isHrefBlank = href.length == 0;

    if (isHrefBlank) continue;

    links.push({ href, title });
  }

  return links;
}
