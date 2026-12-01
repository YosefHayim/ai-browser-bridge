// Lists Claude chats from the sidebar and opens one by id or title.
// A new chat opens https://claude.ai/new, and a title continues only when one chat matches.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { SidebarConversation } from "@/providers/chat-site.ts";
import { rankConversations } from "@/providers/rank-conversation-titles.ts";
import { collapsePageText } from "./page-text.ts";

const claudeOrigin = "https://claude.ai";
const newChatUrl = "https://claude.ai/new";

export async function listConversations(
  page: ChromeTab,
  query?: string,
): Promise<SidebarConversation[]> {
  const links = await page.evaluate(readSidebarLinks);
  const conversations: SidebarConversation[] = [];

  for (const link of links) {
    const conversation = conversationFromClaudeLink(link.href, link.title);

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
    await openAddress(page, newChatUrl);
    return;
  }

  if (conversationId != null && conversationId.length > 0) {
    const fromUrl = readClaudeConversationId(conversationId);
    let chatId = conversationId;

    if (fromUrl != null) chatId = fromUrl;

    const address = `${claudeOrigin}/chat/${encodeURIComponent(chatId)}`;

    await openAddress(page, address);
    return;
  }

  const isOpenConversation = page.url().includes("/chat/");

  if (isOpenConversation) return;

  await openAddress(page, newChatUrl);
}

export function conversationFromClaudeLink(
  href: string,
  rawTitle: string,
): SidebarConversation | undefined {
  const fromUrl = readClaudeConversationId(href);

  if (fromUrl == null) return undefined;

  const title = collapsePageText(rawTitle);
  const isTitleMissing = title.length == 0;

  if (isTitleMissing) return undefined;

  return {
    id: fromUrl,
    title,
    href: new URL(href, claudeOrigin).toString(),
  };
}

// The id after /chat/, stopping at the next slash, question mark, or hash.
// "https://claude.ai/chat/kept?model=opus" gives "kept".
export function readClaudeConversationId(
  conversationUrl: string,
): string | undefined {
  const marker = "/chat/";
  const markerIndex = conversationUrl.indexOf(marker);

  if (markerIndex < 0) return undefined;

  const start = markerIndex + marker.length;
  let end = start;

  while (end < conversationUrl.length) {
    const character = conversationUrl[end];

    if (character == "/" || character == "?" || character == "#") break;

    end += 1;
  }

  if (end == start) return undefined;

  return decodeURIComponent(conversationUrl.slice(start, end));
}

interface SidebarLink {
  href: string;
  title: string;
}

function readSidebarLinks(): SidebarLink[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const links: SidebarLink[] = [];
  const nodes = document.querySelectorAll('nav a[href*="/chat/"]');

  for (const node of nodes) {
    const href = node.getAttribute("href") ?? "";
    const title = node.textContent ?? "";

    if (href.length == 0) continue;

    links.push({ href, title });
  }

  return links;
}

async function openAddress(page: ChromeTab, address: string): Promise<void> {
  const isAlreadyOpen = page.url() == address;

  if (isAlreadyOpen) return;

  const hasQuery = page.url().startsWith(`${address}?`);

  if (hasQuery) return;

  if (page.url().startsWith(`${address}#`)) return;

  await page.goto(address);
}
