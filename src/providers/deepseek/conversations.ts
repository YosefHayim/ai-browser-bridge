// Lists DeepSeek chats from the sidebar and opens one by id or title.
// A new chat opens https://chat.deepseek.com/, and a title continues only when one chat matches.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { SidebarConversation } from "@/providers/chat-site.ts";
import {
  openChatAddress,
  readPathSegment,
} from "@/providers/conversation-url.ts";
import { collapsePageWords } from "@/providers/page-text.ts";
import { rankConversations } from "@/providers/rank-conversation-titles.ts";

const deepSeekOrigin = "https://chat.deepseek.com";
const newChatUrl = "https://chat.deepseek.com/";
const conversationMarker = "/a/chat/s/";

export async function listConversations(
  page: ChromeTab,
  query?: string,
): Promise<SidebarConversation[]> {
  const links = await page.evaluate(readSidebarLinks);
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
    await openChatAddress(page, newChatUrl);
    return;
  }

  const hasConversationId = conversationId != null && conversationId.length > 0;

  if (hasConversationId) {
    const fromUrl = readDeepSeekConversationId(conversationId);
    let chatId = conversationId;

    if (fromUrl != null) chatId = fromUrl;

    const address = `${deepSeekOrigin}/a/chat/s/${encodeURIComponent(chatId)}`;

    await openChatAddress(page, address);
    return;
  }

  const openId = readDeepSeekConversationId(page.url());

  if (openId != null) return;

  await openChatAddress(page, newChatUrl);
}

export function conversationFromDeepSeekLink(
  href: string,
  sidebarTitle: string,
): SidebarConversation | undefined {
  const fromUrl = readDeepSeekConversationId(href);

  if (fromUrl == null) return undefined;

  const title = collapsePageWords(sidebarTitle);
  const isTitleMissing = title.length == 0;

  if (isTitleMissing) return undefined;

  return {
    id: fromUrl,
    title,
    href: new URL(href, deepSeekOrigin).toString(),
  };
}

export function readDeepSeekConversationId(
  conversationUrl: string,
): string | undefined {
  return readPathSegment(conversationUrl, conversationMarker);
}

interface SidebarLink {
  href: string;
  title: string;
}

function readSidebarLinks(): SidebarLink[] {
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
