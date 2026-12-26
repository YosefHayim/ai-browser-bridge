// Opens a ChatGPT conversation and lists the sidebar.
// A new chat leaves the current one, and a title continues only when one conversation matches.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { parseConversationIdFromUrl } from "@/chat/remembered-conversation.ts";
import { rankConversations } from "@/providers/shared/rank-conversation-titles.ts";
import type { SidebarConversation } from "@/providers/sites/chat-site.ts";

const SIDEBAR_WAIT_MILLISECONDS = 8_000;

export async function listConversations(
  page: ChromeTab,
  query?: string,
): Promise<SidebarConversation[]> {
  await waitForConversationLinks(page);

  const conversations = await page.evaluate(getConversationLinks);

  return rankConversations(conversations, query);
}

// ChatGPT draws the sidebar a moment after the page opens. An account without
// chats never draws one, so the wait ends by itself.
async function waitForConversationLinks(page: ChromeTab): Promise<void> {
  const deadline = Date.now() + SIDEBAR_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    const linkCount = await page.count('nav a[href^="/c/"]');

    if (linkCount > 0) {
      return;
    }

    await setTimeout(300);
  }
}

export async function openConversation(
  page: ChromeTab,
  conversationId?: string,
  startNew = false,
): Promise<void> {
  const homeAddress = "https://chatgpt.com/";

  if (startNew) {
    await openFreshConversation(page, homeAddress);
    return;
  }

  const hasConversationId = conversationId != null && conversationId.length > 0;

  if (hasConversationId) {
    const encodedConversationId = encodeURIComponent(conversationId);
    await openAddress(page, `${homeAddress}c/${encodedConversationId}`);
    return;
  }

  // The open browser Conversation is the thread. Leave it in place.
  const isOpenConversation = page.url().includes("/c/");

  if (isOpenConversation) {
    return;
  }

  await openAddress(page, homeAddress);
}

function getConversationLinks(): SidebarConversation[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const conversations: SidebarConversation[] = [];
  const links = Array.from(document.querySelectorAll('nav a[href^="/c/"]'));

  for (const link of links) {
    const href = link.getAttribute("href") ?? "";

    // The last non-empty path segment of `/c/<id>` is the conversation ID.
    const pathParts = href
      .split("/")
      .filter((pathSegment) => pathSegment.length > 0);
    const id = pathParts.at(-1) ?? "";
    const isIdMissing = id.length == 0;

    if (isIdMissing) {
      continue;
    }

    // Collapsed DOM whitespace keeps sidebar titles stable.
    // "Bridge\n  notes" becomes "Bridge notes".
    const spacedTitle = link.textContent ?? "";
    let title = "";
    let wasPreviousSpace = false;

    for (const character of spacedTitle) {
      const space = " \n\r\t\f\v\u00a0".includes(character);

      if (space) {
        wasPreviousSpace = title.length > 0;
        continue;
      }

      if (wasPreviousSpace) {
        title += " ";
      }

      wasPreviousSpace = false;
      title += character;
    }

    const isTitleMissing = title.length == 0;

    if (isTitleMissing) {
      continue;
    }

    const absoluteHref = new URL(href, location.origin).toString();

    conversations.push({ id, title, href: absoluteHref });
  }

  return conversations;
}

async function openFreshConversation(
  page: ChromeTab,
  homeAddress: string,
): Promise<void> {
  // Home can restore the last conversation after the address loads.
  // New chat has to leave that conversation before any prompt is typed.
  const clicked = await page.evaluate(clickExactNewChat, "New chat");

  if (clicked != true) {
    await page.clickFirst([
      'a[aria-label="New chat"]',
      'button[aria-label="New chat"]',
    ]);
  }

  const stillOpen = parseConversationIdFromUrl(page.url()) != null;

  if (stillOpen) {
    await openAddress(page, homeAddress);
  }

  const blank = await waitForBlankChat(page);

  if (blank) {
    return;
  }

  throw new Error(
    "New chat stayed on an existing conversation. Nothing was sent.",
  );
}

function clickExactNewChat(wantedName: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const newChatControls = document.querySelectorAll("a, button");
  let shownName = "";

  for (const newChatControl of newChatControls) {
    shownName = newChatControl.getAttribute("aria-label") ?? "";

    if (shownName != wantedName) {
      continue;
    }

    if (newChatControl instanceof HTMLElement) {
      newChatControl.click();
    }

    return true;
  }

  return false;
}

async function waitForBlankChat(page: ChromeTab): Promise<boolean> {
  let attempt = 0;

  while (attempt < 8) {
    const conversationId = parseConversationIdFromUrl(page.url());

    if (conversationId == null) {
      return true;
    }

    attempt += 1;

    if (attempt == 8) {
      return false;
    }

    await setTimeout(250);
  }

  return false;
}

async function openAddress(page: ChromeTab, address: string): Promise<void> {
  const isAlreadyOpen = isMatchingAddress(page.url(), address);

  if (isAlreadyOpen) {
    return;
  }

  await page.goto(address);
}

export function findConversationId(
  conversations: SidebarConversation[],
  query: string,
): string {
  const trimmed = query.trim();

  if (trimmed.length == 0) {
    throw new Error("Pass a conversation id or title.");
  }

  const idInUrl = parseConversationIdFromUrl(trimmed);

  if (idInUrl != null) {
    return idInUrl;
  }

  for (const conversation of conversations) {
    if (conversation.id == trimmed) {
      return conversation.id;
    }
  }

  if (isConversationUuid(trimmed)) {
    return trimmed;
  }

  if (isLongOpaqueConversationId(trimmed)) {
    return trimmed;
  }

  const ranked = rankConversations(conversations, trimmed);

  if (ranked.length == 0) {
    throw new Error(`No conversation matches "${trimmed}".`);
  }

  const best = ranked[0];

  if (best == null) {
    throw new Error(`No conversation matches "${trimmed}".`);
  }

  const second = ranked[1];
  let bestScore = 0;
  let secondScore = -1;

  if (best.score != null) {
    bestScore = best.score;
  }

  if (second != null && second.score != null) {
    secondScore = second.score;
  }

  if (bestScore >= 2_000 && secondScore < 2_000) {
    return best.id;
  }

  if (bestScore >= 1_000 && secondScore < 1_000) {
    return best.id;
  }

  if (second == null) {
    return best.id;
  }

  throw new Error(describeCloseMatches(trimmed, ranked));
}

function describeCloseMatches(
  query: string,
  ranked: SidebarConversation[],
): string {
  const noticeLines = [`Several conversations match "${query}". Pass an id.`];
  let shownCount = 0;

  for (const conversation of ranked) {
    if (shownCount == 8) {
      break;
    }

    const score = conversation.score ?? 0;

    noticeLines.push(`${conversation.id} ${conversation.title} ${score}`);
    shownCount += 1;
  }

  return noticeLines.join("\n");
}

// Eight, four, four, four, then twelve hex characters, with hyphens between.
// "6ba7b810-9dad-11d1-80b4-00c04fd430c8" is an id. "bridge notes" is a title.
function isConversationUuid(conversationId: string): boolean {
  const groups = conversationId.split("-");
  const lengths = [8, 4, 4, 4, 12];

  if (groups.length != lengths.length) {
    return false;
  }

  let index = 0;

  while (index < groups.length) {
    const group = groups[index];
    const length = lengths[index];

    if (group == null || length == null) {
      return false;
    }

    if (group.length != length) {
      return false;
    }

    if (isOnlyHexDigits(group) == false) {
      return false;
    }

    index += 1;
  }

  return true;
}

// ChatGPT shows a chat it has not saved yet at /c/local-chatgpt:<uuid>.
export const unsavedConversationPrefix = "local-chatgpt:";

// Only a whole ChatGPT id: a lowercase UUID, with "local-chatgpt:" before it
// when ChatGPT has not saved the chat yet. A title or a part of an id fails.
export function isExactConversationId(conversationId: string): boolean {
  let uuid = conversationId;

  if (conversationId.startsWith(unsavedConversationPrefix)) {
    uuid = conversationId.slice(unsavedConversationPrefix.length);
  }

  const isLowercase = uuid == uuid.toLowerCase();

  return isLowercase && isConversationUuid(uuid);
}

// An id or a chat address names its chat without a look at the chat list.
export function parseExactConversationId(
  askedChat: string,
): string | undefined {
  const trimmed = askedChat.trim();
  const idInAddress = parseConversationIdFromUrl(trimmed);

  if (idInAddress != null) {
    return idInAddress;
  }

  if (isExactConversationId(trimmed)) {
    return trimmed;
  }

  return undefined;
}

// A long id with no spaces: letters, digits, underscores, and hyphens only.
// "chatgpt_01h2abcDEF-kept-id" counts once it is at least 20 characters.
function isLongOpaqueConversationId(conversationId: string): boolean {
  const isIdTooShort = conversationId.length < 20;

  if (isIdTooShort) {
    return false;
  }

  for (const character of conversationId) {
    const digit = character >= "0" && character <= "9";
    const upper = character >= "A" && character <= "Z";
    const lower = character >= "a" && character <= "z";
    const mark = character == "_" || character == "-";

    if (digit || upper || lower || mark) {
      continue;
    }

    return false;
  }

  return true;
}

// Every character is 0-9 or a-f. "9dad" passes. "note" does not.
function isOnlyHexDigits(hexGroup: string): boolean {
  const isHexGroupEmpty = hexGroup.length == 0;

  if (isHexGroupEmpty) {
    return false;
  }

  for (const character of hexGroup) {
    const digit = character >= "0" && character <= "9";
    const lower = character.toLowerCase();
    const letter = lower >= "a" && lower <= "f";

    if (digit == false && letter == false) {
      return false;
    }
  }

  return true;
}

function isMatchingAddress(currentUrl: string, address: string): boolean {
  const isExact = currentUrl == address;

  if (isExact) {
    return true;
  }

  const hasQuery = currentUrl.startsWith(`${address}?`);

  if (hasQuery) {
    return true;
  }

  return currentUrl.startsWith(`${address}#`);
}
