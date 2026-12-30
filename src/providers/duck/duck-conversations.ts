// Lists Duck.ai chats from the sidebar and opens one by its title.
// Duck.ai keeps those chats on this device, so a new chat opens https://duck.ai/chat.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  openChatAddress,
  parsePathSegment,
} from "@/providers/shared/conversation-url.ts";
import { collapsePageWords } from "@/providers/shared/page-text.ts";
import { rankConversations } from "@/providers/shared/rank-conversation-titles.ts";
import type { SidebarConversation } from "@/providers/sites/chat-site.ts";

const NEW_CHAT_URL = "https://duck.ai/chat";
const CHAT_NOT_OPEN_MESSAGE =
  "The Duck.ai chat did not open. Nothing was sent.";
const duckSidebarSelector = "[data-testid='ChatsList'] [role='button']";
const duckTurnSelector = [
  '[data-testid="user-message"] p',
  'div[id*="-assistant-message-"]:not([id^="heading-"]) .space-y-4',
].join(", ");
// The sidebar is drawn a moment after the page opens.
const SIDEBAR_WAIT_MILLISECONDS = 8_000;

export async function listConversations(
  page: ChromeTab,
  query?: string,
): Promise<SidebarConversation[]> {
  const sidebarChats = await getSidebarChats(page);
  const conversations: SidebarConversation[] = [];
  const seenTitles = new Set<string>();

  for (const sidebarChat of sidebarChats) {
    const conversation = parseDuckConversation(sidebarChat.title);

    if (conversation == null) {
      continue;
    }

    if (seenTitles.has(conversation.id)) {
      continue;
    }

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

    if (existingTurns == 0) {
      return;
    }

    const clicked = await page.evaluate(clickNewDuckChat);

    if (clicked == false) {
      throw new Error("Duck.ai new chat was not found.");
    }

    return;
  }

  const hasConversationId = conversationId != null && conversationId.length > 0;

  if (hasConversationId) {
    const chatAddress = getDuckChatAddress(conversationId);

    if (chatAddress != null) {
      await openChatAddress(page, chatAddress);
      await waitForDuckTurn(page);

      const askedChatId = parseDuckConversationId(chatAddress);
      const openChatId = parseDuckConversationId(page.url());

      if (openChatId != askedChatId) {
        throw new Error(CHAT_NOT_OPEN_MESSAGE);
      }

      return;
    }

    await openListedChat(page, conversationId);
    await waitForDuckTurn(page);
    return;
  }

  const composerCount = await page.count('textarea[name="user-prompt"]');

  const hasComposer = composerCount > 0;

  if (hasComposer) {
    return;
  }

  await openChatAddress(page, NEW_CHAT_URL);
}

interface SidebarChat {
  title: string;
  rowWords: string;
}

async function getSidebarChats(page: ChromeTab): Promise<SidebarChat[]> {
  const deadline = Date.now() + SIDEBAR_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    const chatCount = await page.count(duckSidebarSelector);

    if (chatCount > 0) {
      break;
    }

    await setTimeout(300);
  }

  return await page.evaluate(getSidebarChatsInPage, duckSidebarSelector);
}

async function openListedChat(page: ChromeTab, title: string): Promise<void> {
  const sidebarChats = await getSidebarChats(page);
  const namedChats = sidebarChats.filter(function hasTitle(sidebarChat) {
    return collapsePageWords(sidebarChat.title) == title;
  });
  const namedChat = namedChats[0];

  if (namedChat == null) {
    throw new Error("Duck.ai chat was not found.");
  }

  if (namedChats.length > 1) {
    throw new Error(
      `${namedChats.length} Duck.ai chats have this title. Rename one of them, or pass the chat's address.`,
    );
  }

  await leaveOpenChat(page);

  const clicked = await page.evaluate(clickSidebarChat, {
    chatSelector: duckSidebarSelector,
    rowWords: namedChat.rowWords,
  });

  if (clicked == false) {
    throw new Error("Duck.ai chat was not found.");
  }
}

// The sidebar gives a title and no chat id, so the page cannot say which chat
// it shows. An empty new chat first means the next messages are the named chat's.
// A page with no messages can still be loading its last chat, so it leaves too.
async function leaveOpenChat(page: ChromeTab): Promise<void> {
  const clicked = await page.evaluate(clickNewDuckChat);

  if (clicked == false) {
    throw new Error("Duck.ai new chat was not found.");
  }

  const deadline = Date.now() + 8_000;

  while (Date.now() < deadline) {
    const remainingTurns = await page.count(duckTurnSelector);

    if (remainingTurns == 0) {
      return;
    }

    await setTimeout(300);
  }

  throw new Error(CHAT_NOT_OPEN_MESSAGE);
}

function getSidebarChatsInPage(chatSelector: string): SidebarChat[] {
  // Playwright serializes this function into the page, so it stays self-contained.
  const sidebarChats: SidebarChat[] = [];
  const chatRows = document.querySelectorAll(chatSelector);

  for (const chatRow of chatRows) {
    const rowWords = chatRow.textContent ?? "";
    const titleWords = chatRow.children[0]?.textContent ?? "";
    let title = rowWords;

    // A row with more parts, such as a date, keeps its title in the first one.
    if (chatRow.children.length > 1 && titleWords.trim().length > 0) {
      title = titleWords;
    }

    sidebarChats.push({ title, rowWords });
  }

  return sidebarChats;
}

function clickSidebarChat(chat: {
  chatSelector: string;
  rowWords: string;
}): boolean {
  // Playwright serializes this function into the page, so it stays self-contained.
  const chatRows = document.querySelectorAll(chat.chatSelector);

  for (const chatRow of chatRows) {
    if (
      chatRow.textContent == chat.rowWords &&
      chatRow instanceof HTMLElement
    ) {
      chatRow.click();

      return true;
    }
  }

  return false;
}

export function parseDuckConversation(
  sidebarTitle: string,
): SidebarConversation | undefined {
  const title = collapsePageWords(sidebarTitle);
  const isTitleMissing = title.length == 0;

  if (isTitleMissing) {
    return undefined;
  }

  if (isDuckChromeLabel(title)) {
    return undefined;
  }

  return {
    id: title,
    title,
    href: NEW_CHAT_URL,
  };
}

export function parseDuckConversationId(
  conversationUrl: string,
): string | undefined {
  const fromQuery = parseChatIdQuery(conversationUrl);

  if (fromQuery != null) {
    return fromQuery;
  }

  if (conversationUrl.includes("duck.ai")) {
    return parsePathSegment(conversationUrl, "/chat/");
  }

  if (conversationUrl.startsWith("http://")) {
    return undefined;
  }

  if (conversationUrl.startsWith("https://")) {
    return undefined;
  }

  return conversationUrl;
}

export function getDuckChatAddress(conversationId: string): string | undefined {
  if (conversationId.includes("duck.ai")) {
    const chatId = parseDuckConversationId(conversationId);

    if (chatId == null) {
      return undefined;
    }

    return `https://duck.ai/chat?chatID=${encodeURIComponent(chatId)}`;
  }

  if (isDuckChatId(conversationId) == false) {
    return undefined;
  }

  return `https://duck.ai/chat?chatID=${encodeURIComponent(conversationId)}`;
}

function parseChatIdQuery(pageAddress: string): string | undefined {
  const marker = "chatID=";
  const markerIndex = pageAddress.indexOf(marker);

  const isMarkerMissing = markerIndex < 0;

  if (isMarkerMissing) {
    return undefined;
  }

  const start = markerIndex + marker.length;
  let end = start;

  while (end < pageAddress.length) {
    const character = pageAddress[end];

    if (character == "&" || character == "#" || character == " ") {
      break;
    }

    end += 1;
  }

  if (end == start) {
    return undefined;
  }

  return decodeURIComponent(pageAddress.slice(start, end));
}

function isDuckChatId(chatId: string): boolean {
  const idGroups = chatId.split("-");

  const isPartCountWrong = idGroups.length != 5;

  if (isPartCountWrong) {
    return false;
  }

  const lengths = [8, 4, 4, 4, 12];
  let index = 0;

  for (const idGroup of idGroups) {
    const isPartLengthWrong = idGroup.length != lengths[index];

    if (isPartLengthWrong) {
      return false;
    }

    for (const character of idGroup) {
      const isHex = "0123456789abcdefABCDEF".includes(character);

      if (isHex == false) {
        return false;
      }
    }

    index += 1;
  }

  return true;
}

export function isDuckChromeLabel(title: string): boolean {
  if (title.includes("⌘")) {
    return true;
  }

  if (title.startsWith("New Chat")) {
    return true;
  }

  if (title.startsWith("New Voice")) {
    return true;
  }

  if (title.startsWith("New Image")) {
    return true;
  }

  if (title.startsWith("Settings")) {
    return true;
  }

  if (title == "Search chats") {
    return true;
  }

  if (title == "DuckDuckGo") {
    return true;
  }

  if (title == "Get the App") {
    return true;
  }

  if (title.startsWith("Hide sidebar")) {
    return true;
  }

  return false;
}

async function waitForDuckTurn(page: ChromeTab): Promise<void> {
  const deadline = Date.now() + 8_000;

  while (Date.now() < deadline) {
    const turnCount = await page.count(duckTurnSelector);

    const hasTurns = turnCount > 0;

    if (hasTurns) {
      return;
    }

    await setTimeout(300);
  }

  throw new Error(CHAT_NOT_OPEN_MESSAGE);
}

function clickNewDuckChat(): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const newChatButtons = document.querySelectorAll("button");
  let buttonName = "";
  let wasPreviousSpace = false;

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

      if (wasPreviousSpace) {
        buttonName += " ";
      }

      wasPreviousSpace = false;
      buttonName += character;
    }

    if (buttonName.startsWith("New Chat") == false) {
      continue;
    }

    if (newChatButton instanceof HTMLElement == false) {
      continue;
    }

    newChatButton.click();

    return true;
  }

  return false;
}
