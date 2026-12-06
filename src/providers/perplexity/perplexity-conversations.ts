// Lists Perplexity chats from the sidebar and opens one by id or title.
// A new chat opens https://www.perplexity.ai/, and a title continues only when one chat matches.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { SidebarConversation } from "@/providers/chat-site.ts";
import {
  openChatAddress,
  pickPathSegment,
} from "@/providers/conversation-url.ts";
import { collapsePageWords } from "@/providers/page-text.ts";
import { rankConversations } from "@/providers/rank-conversation-titles.ts";

const PERPLEXITY_ORIGIN = "https://www.perplexity.ai";
const NEW_CHAT_URL = "https://www.perplexity.ai/";
const SESSION_MARKER = "/session/";
const SEARCH_MARKER = "/search/";

export async function listConversations(
  page: ChromeTab,
  query?: string,
): Promise<SidebarConversation[]> {
  const links = await page.evaluate(getSidebarLinks);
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
    await openChatAddress(page, NEW_CHAT_URL);
    return;
  }

  const hasConversationId = conversationId != null && conversationId.length > 0;

  if (hasConversationId) {
    const fromUrl = pickPerplexityConversationId(conversationId);
    let chatId = conversationId;

    if (fromUrl != null) chatId = fromUrl;

    let marker = SESSION_MARKER;

    if (conversationId.includes(SEARCH_MARKER)) marker = SEARCH_MARKER;

    const address = `${PERPLEXITY_ORIGIN}${marker}${encodeURIComponent(chatId)}`;

    await openChatAddress(page, address);
    return;
  }

  const openId = pickPerplexityConversationId(page.url());

  if (openId != null) return;

  await openChatAddress(page, NEW_CHAT_URL);
}

export function conversationFromPerplexityLink(
  href: string,
  sidebarTitle: string,
): SidebarConversation | undefined {
  const fromUrl = pickPerplexityConversationId(href);

  if (fromUrl == null) return undefined;

  const title = collapsePageWords(sidebarTitle);
  const isTitleMissing = title.length == 0;

  if (isTitleMissing) return undefined;

  return {
    id: fromUrl,
    title,
    href: new URL(href, PERPLEXITY_ORIGIN).toString(),
  };
}

export function pickPerplexityConversationId(
  conversationUrl: string,
): string | undefined {
  const fromSession = pickPathSegment(conversationUrl, SESSION_MARKER);

  if (fromSession != null) return fromSession;

  return pickPathSegment(conversationUrl, SEARCH_MARKER);
}

interface SidebarLink {
  href: string;
  title: string;
}

function getSidebarLinks(): SidebarLink[] {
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
