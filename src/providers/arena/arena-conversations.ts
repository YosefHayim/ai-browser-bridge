// Lists Arena chats from the sidebar and opens one by id or title.
// A new chat opens https://arena.ai/code/direct.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { SidebarConversation } from "@/providers/chat-site.ts";
import {
  openChatAddress,
  pickPathSegment,
} from "@/providers/conversation-url.ts";
import { collapsePageWords } from "@/providers/page-text.ts";
import { rankConversations } from "@/providers/rank-conversation-titles.ts";
import { ARENA_COMPOSER_SELECTOR } from "./arena-composer.ts";

const ARENA_ORIGIN = "https://arena.ai";
const NEW_CHAT_URL = "https://arena.ai/code/direct";
const CONVERSATION_MARKER = "/c/";

export async function listConversations(
  page: ChromeTab,
  query?: string,
): Promise<SidebarConversation[]> {
  await waitForArenaComposer(page);
  await waitForArenaSidebar(page);

  const links = await page.evaluate(getSidebarLinks);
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
  var chatId = "";

  if (conversationId != null) chatId = conversationId;

  const isNewChat = startNew;

  if (isNewChat) {
    await openChatAddress(page, NEW_CHAT_URL);
    await waitForArenaComposer(page);
    return;
  }

  const hasChatId = chatId.length > 0;

  if (hasChatId) {
    const fromUrl = pickArenaConversationId(chatId);

    if (fromUrl != null) chatId = fromUrl;

    await openArenaChat(page, chatId);
    return;
  }

  const openId = pickArenaConversationId(page.url());

  if (openId != null) return;

  await openChatAddress(page, NEW_CHAT_URL);
}

async function openArenaChat(page: ChromeTab, chatId: string): Promise<void> {
  const openId = pickArenaConversationId(page.url());

  if (openId == chatId) {
    const turns = await page.count("ol .prose");

    const hasTurns = turns > 0;

    if (hasTurns) return;
  }

  // A direct load of /c/ stays on the loading skeleton. The booted app can open the chat.
  await ensureArenaApp(page);

  const clicked = await clickArenaChat(page, chatId);

  if (clicked == false) throw new Error("Arena chat was not found.");

  await waitForArenaTurn(page);
}

async function clickArenaChat(
  page: ChromeTab,
  chatId: string,
): Promise<boolean> {
  const deadline = Date.now() + 8_000;

  while (Date.now() < deadline) {
    const clicked = await page.evaluate(clickArenaSidebarChat, chatId);

    if (clicked == true) return true;

    await setTimeout(300);
  }

  return false;
}

async function ensureArenaApp(page: ChromeTab): Promise<void> {
  const composer = await page.count(ARENA_COMPOSER_SELECTOR);

  const hasComposer = composer > 0;

  if (hasComposer) return;

  const turns = await page.count("ol .prose");

  const hasTurns = turns > 0;

  if (hasTurns) return;

  await openChatAddress(page, NEW_CHAT_URL);
  await waitForArenaComposer(page);
}

async function waitForArenaComposer(page: ChromeTab): Promise<void> {
  const deadline = Date.now() + 8_000;

  while (Date.now() < deadline) {
    const composer = await page.count(ARENA_COMPOSER_SELECTOR);

    const hasComposer = composer > 0;

    if (hasComposer) return;

    await setTimeout(300);
  }
}

async function waitForArenaSidebar(page: ChromeTab): Promise<void> {
  const deadline = Date.now() + 8_000;

  while (Date.now() < deadline) {
    const links = await page.count('a[href*="/c/"]');

    const hasChatLinks = links > 0;

    if (hasChatLinks) return;

    await setTimeout(300);
  }
}

async function waitForArenaTurn(page: ChromeTab): Promise<void> {
  const deadline = Date.now() + 8_000;

  while (Date.now() < deadline) {
    const turns = await page.count("ol .prose");

    const hasTurns = turns > 0;

    if (hasTurns) return;

    await setTimeout(300);
  }
}

export function conversationFromArenaLink(
  href: string,
  sidebarTitle: string,
): SidebarConversation | undefined {
  const fromUrl = pickArenaConversationId(href);

  if (fromUrl == null) return undefined;

  const title = collapsePageWords(sidebarTitle);
  const isTitleMissing = title.length == 0;

  if (isTitleMissing) return undefined;

  return {
    id: fromUrl,
    title,
    href: new URL(href, ARENA_ORIGIN).toString(),
  };
}

export function pickArenaConversationId(
  conversationUrl: string,
): string | undefined {
  return pickPathSegment(conversationUrl, CONVERSATION_MARKER);
}

interface SidebarLink {
  href: string;
  title: string;
}

function clickArenaSidebarChat(chatId: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const chatLinks = document.querySelectorAll('a[href*="/c/"]');

  for (const chatLink of chatLinks) {
    const href = chatLink.getAttribute("href") ?? "";

    if (href.includes(`/c/${chatId}`) == false) continue;
    if (chatLink instanceof HTMLElement == false) continue;

    chatLink.click();

    return true;
  }

  return false;
}

function getSidebarLinks(): SidebarLink[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const links: SidebarLink[] = [];
  const chatLinks = document.querySelectorAll('a[href*="/c/"]');

  for (const chatLink of chatLinks) {
    const href = chatLink.getAttribute("href") ?? "";
    const title = chatLink.textContent ?? "";

    const isHrefBlank = href.length == 0;

    if (isHrefBlank) continue;

    links.push({ href, title });
  }

  return links;
}
