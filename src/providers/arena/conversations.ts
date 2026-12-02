// Lists Arena chats from the sidebar and opens one by id or title.
// A new chat opens Direct at https://arena.ai/code/direct.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { SidebarConversation } from "@/providers/chat-site.ts";
import {
  openChatAddress,
  readPathSegment,
} from "@/providers/conversation-url.ts";
import { collapsePageText } from "@/providers/page-text.ts";
import { rankConversations } from "@/providers/rank-conversation-titles.ts";

const arenaOrigin = "https://arena.ai";
const newChatUrl = "https://arena.ai/code/direct";
const conversationMarker = "/c/";

export async function listConversations(
  page: ChromeTab,
  query?: string,
): Promise<SidebarConversation[]> {
  const links = await page.evaluate(readSidebarLinks);
  const conversations: SidebarConversation[] = [];

  for (const link of links) {
    const conversation = conversationFromArenaLink(link.href, link.title);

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
  if (startNew) {
    await openChatAddress(page, newChatUrl);
    return;
  }

  if (conversationId != null && conversationId.length > 0) {
    const fromUrl = readArenaConversationId(conversationId);
    let chatId = conversationId;

    if (fromUrl != null) chatId = fromUrl;

    const address = `${arenaOrigin}/c/${encodeURIComponent(chatId)}`;

    await openChatAddress(page, address);
    return;
  }

  const openId = readArenaConversationId(page.url());

  if (openId != null) return;

  await openChatAddress(page, newChatUrl);
}

export function conversationFromArenaLink(
  href: string,
  rawTitle: string,
): SidebarConversation | undefined {
  const fromUrl = readArenaConversationId(href);

  if (fromUrl == null) return undefined;

  const title = collapsePageText(rawTitle);
  const isTitleMissing = title.length == 0;

  if (isTitleMissing) return undefined;

  return {
    id: fromUrl,
    title,
    href: new URL(href, arenaOrigin).toString(),
  };
}

export function readArenaConversationId(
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
  const nodes = document.querySelectorAll('a[href*="/c/"]');

  for (const node of nodes) {
    const href = node.getAttribute("href") ?? "";
    const title = node.textContent ?? "";

    if (href.length == 0) continue;

    links.push({ href, title });
  }

  return links;
}
