// Lists Perplexity chats from the sidebar and opens one by id or title.
// A new chat opens https://www.perplexity.ai/, and a title continues only when one chat matches.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { SidebarConversation } from "@/providers/chat-site.ts";
import {
  openChatAddress,
  readPathSegment,
} from "@/providers/conversation-url.ts";
import { collapsePageWords } from "@/providers/page-text.ts";
import { rankConversations } from "@/providers/rank-conversation-titles.ts";

const perplexityOrigin = "https://www.perplexity.ai";
const newChatUrl = "https://www.perplexity.ai/";
const sessionMarker = "/session/";
const searchMarker = "/search/";

export async function listConversations(
  page: ChromeTab,
  query?: string,
): Promise<SidebarConversation[]> {
  const links = await page.evaluate(readSidebarLinks);
  const conversations: SidebarConversation[] = [];

  for (const link of links) {
    const conversation = conversationFromPerplexityLink(link.href, link.title);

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
    const fromUrl = readPerplexityConversationId(conversationId);
    let chatId = conversationId;

    if (fromUrl != null) chatId = fromUrl;

    let marker = sessionMarker;

    if (conversationId.includes(searchMarker)) marker = searchMarker;

    const address = `${perplexityOrigin}${marker}${encodeURIComponent(chatId)}`;

    await openChatAddress(page, address);
    return;
  }

  const openId = readPerplexityConversationId(page.url());

  if (openId != null) return;

  await openChatAddress(page, newChatUrl);
}

export function conversationFromPerplexityLink(
  href: string,
  sidebarTitle: string,
): SidebarConversation | undefined {
  const fromUrl = readPerplexityConversationId(href);

  if (fromUrl == null) return undefined;

  const title = collapsePageWords(sidebarTitle);
  const isTitleMissing = title.length == 0;

  if (isTitleMissing) return undefined;

  return {
    id: fromUrl,
    title,
    href: new URL(href, perplexityOrigin).toString(),
  };
}

export function readPerplexityConversationId(
  conversationUrl: string,
): string | undefined {
  const fromSession = readPathSegment(conversationUrl, sessionMarker);

  if (fromSession != null) return fromSession;

  return readPathSegment(conversationUrl, searchMarker);
}

interface SidebarLink {
  href: string;
  title: string;
}

function readSidebarLinks(): SidebarLink[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const links: SidebarLink[] = [];
  const chatLinks = document.querySelectorAll(
    'a[href*="/session/"], a[href*="/search/"]',
  );

  for (const chatLink of chatLinks) {
    const href = chatLink.getAttribute("href") ?? "";
    const title = chatLink.textContent ?? "";

    const isHrefBlank = href.length == 0;

    if (isHrefBlank) continue;

    links.push({ href, title });
  }

  return links;
}
