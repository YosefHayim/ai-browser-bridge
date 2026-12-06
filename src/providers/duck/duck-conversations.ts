// Lists Duck.ai chats from the sidebar and opens one by its title.
// Duck.ai keeps those chats on this device, so a new chat opens https://duck.ai/chat.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { SidebarConversation } from "@/providers/chat-site.ts";
import {
  openChatAddress,
  pickPathSegment,
} from "@/providers/conversation-url.ts";
import { collapsePageWords } from "@/providers/page-text.ts";
import { rankConversations } from "@/providers/rank-conversation-titles.ts";

const NEW_CHAT_URL = "https://duck.ai/chat";

export async function listConversations(
  page: ChromeTab,
  query?: string,
): Promise<SidebarConversation[]> {
  const titles = await page.evaluate(getDuckSidebarTitles);
  const conversations: SidebarConversation[] = [];
  const seenTitles = new Set<string>();

  for (const sidebarTitle of titles) {
    const conversation = conversationFromDuckTitle(sidebarTitle);

    if (conversation == null) continue;
    if (seenTitles.has(conversation.id)) continue;

    seenTitles.add(conversation.id);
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

    const existingTurns = await page.count('[data-testid="user-message"]');

    if (existingTurns == 0) return;

    const clicked = await page.evaluate(clickNewDuckChat);

    if (clicked == false) throw new Error("Duck.ai new chat was not found.");

    return;
  }

  const hasConversationId = conversationId != null && conversationId.length > 0;

  if (hasConversationId) {
    const chatAddress = duckChatAddress(conversationId);

    if (chatAddress != null) {
      await openChatAddress(page, chatAddress);
      await waitForDuckTurn(page);
      return;
    }

    const clicked = await page.evaluate(clickDuckSidebarChat, conversationId);

    if (clicked == false) throw new Error("Duck.ai chat was not found.");

    return;
  }

  const composerCount = await page.count('textarea[name="user-prompt"]');

  const hasComposer = composerCount > 0;

  if (hasComposer) return;

  await openChatAddress(page, NEW_CHAT_URL);
}

export function conversationFromDuckTitle(
  sidebarTitle: string,
): SidebarConversation | undefined {
  const title = collapsePageWords(sidebarTitle);
  const isTitleMissing = title.length == 0;

  if (isTitleMissing) return undefined;
  if (isDuckChromeLabel(title)) return undefined;

  return {
    id: title,
    title,
    href: NEW_CHAT_URL,
  };
}

export function pickDuckConversationId(
  conversationUrl: string,
): string | undefined {
  const fromQuery = pickChatIdQuery(conversationUrl);

  if (fromQuery != null) return fromQuery;

  if (conversationUrl.includes("duck.ai")) {
    return pickPathSegment(conversationUrl, "/chat/");
  }

  if (conversationUrl.startsWith("http://")) return undefined;
  if (conversationUrl.startsWith("https://")) return undefined;

  return conversationUrl;
}

export function duckChatAddress(conversationId: string): string | undefined {
  if (conversationId.includes("duck.ai")) {
    const chatId = pickDuckConversationId(conversationId);

    if (chatId == null) return undefined;

    return `https://duck.ai/chat?chatID=${encodeURIComponent(chatId)}`;
  }

  if (isDuckChatId(conversationId) == false) return undefined;

  return `https://duck.ai/chat?chatID=${encodeURIComponent(conversationId)}`;
}

function pickChatIdQuery(pageAddress: string): string | undefined {
  const marker = "chatID=";
  const markerIndex = pageAddress.indexOf(marker);

  const isMarkerMissing = markerIndex < 0;

  if (isMarkerMissing) return undefined;

  const start = markerIndex + marker.length;
  let end = start;

  while (end < pageAddress.length) {
    const character = pageAddress[end];

    if (character == "&" || character == "#" || character == " ") break;

    end += 1;
  }

  if (end == start) return undefined;

  return decodeURIComponent(pageAddress.slice(start, end));
}

function isDuckChatId(chatId: string): boolean {
  const idGroups = chatId.split("-");

  const isPartCountWrong = idGroups.length != 5;

  if (isPartCountWrong) return false;

  const lengths = [8, 4, 4, 4, 12];
  var index = 0;

  for (const idGroup of idGroups) {
    const isPartLengthWrong = idGroup.length != lengths[index];

    if (isPartLengthWrong) return false;

    for (const character of idGroup) {
      const isHex = "0123456789abcdefABCDEF".includes(character);

      if (isHex == false) return false;
    }

    index += 1;
  }

  return true;
}

export function isDuckChromeLabel(title: string): boolean {
  if (title.includes("⌘")) return true;
  if (title.startsWith("New Chat")) return true;
  if (title.startsWith("New Voice")) return true;
  if (title.startsWith("New Image")) return true;
  if (title.startsWith("Settings")) return true;
  if (title == "Search chats") return true;
  if (title == "DuckDuckGo") return true;
  if (title == "Get the App") return true;
  if (title.startsWith("Hide sidebar")) return true;

  return false;
}

async function waitForDuckTurn(page: ChromeTab): Promise<void> {
  const turnSelector = [
    '[data-testid="user-message"] p',
    'div[id*="-assistant-message-"]:not([id^="heading-"]) .space-y-4',
  ].join(", ");
  const deadline = Date.now() + 8_000;

  while (Date.now() < deadline) {
    const turnCount = await page.count(turnSelector);

    const hasTurns = turnCount > 0;

    if (hasTurns) return;

    await setTimeout(300);
  }
}

function getDuckSidebarTitles(): string[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const titles: string[] = [];
  const chatButtons = document.querySelectorAll(
    "[data-testid='ChatsList'] [role='button']",
  );
  var sidebarTitle = "";
  var wasPreviousSpace = false;

  for (const chatButton of chatButtons) {
    const spacedTitle = chatButton.textContent ?? "";

    sidebarTitle = "";
    wasPreviousSpace = false;

    for (const character of spacedTitle) {
      const isSpace = " \n\r\t\f\v\u00a0".includes(character);

      if (isSpace) {
        wasPreviousSpace = sidebarTitle.length > 0;
        continue;
      }

      if (wasPreviousSpace) sidebarTitle += " ";

      wasPreviousSpace = false;
      sidebarTitle += character;
    }

    const isTitleBlank = sidebarTitle.length == 0;

    if (isTitleBlank) continue;

    titles.push(sidebarTitle);
  }

  return titles;
}

function clickNewDuckChat(): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const newChatButtons = document.querySelectorAll("button");
  var buttonName = "";
  var wasPreviousSpace = false;

  for (const newChatButton of newChatButtons) {
    const spacedButtonName = newChatButton.textContent ?? "";

    buttonName = "";
    wasPreviousSpace = false;

    for (const character of spacedButtonName) {
      const isSpace = " \n\r\t\f\v\u00a0".includes(character);

      if (isSpace) {
        wasPreviousSpace = buttonName.length > 0;
        continue;
      }

      if (wasPreviousSpace) buttonName += " ";

      wasPreviousSpace = false;
      buttonName += character;
    }

    if (buttonName.startsWith("New Chat") == false) continue;
    if (newChatButton instanceof HTMLElement == false) continue;

    newChatButton.click();

    return true;
  }

  return false;
}

function clickDuckSidebarChat(title: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const chatButtons = document.querySelectorAll(
    "[data-testid='ChatsList'] [role='button']",
  );
  var sidebarTitle = "";
  var wasPreviousSpace = false;

  for (const chatButton of chatButtons) {
    const spacedTitle = chatButton.textContent ?? "";

    sidebarTitle = "";
    wasPreviousSpace = false;

    for (const character of spacedTitle) {
      const isSpace = " \n\r\t\f\v\u00a0".includes(character);

      if (isSpace) {
        wasPreviousSpace = sidebarTitle.length > 0;
        continue;
      }

      if (wasPreviousSpace) sidebarTitle += " ";

      wasPreviousSpace = false;
      sidebarTitle += character;
    }

    if (sidebarTitle != title) continue;
    if (chatButton instanceof HTMLElement == false) continue;

    chatButton.click();

    return true;
  }

  return false;
}
