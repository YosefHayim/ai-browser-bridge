import type { ChromeTab } from "@/browser/browser-controller.ts";
import type { SidebarConversationRef } from "@/providers/types.ts";
import { rankConversations } from "./fuzzy.ts";

export async function listConversations(
  page: ChromeTab,
  query?: string,
): Promise<SidebarConversationRef[]> {
  const conversations = await page.evaluate(readConversationLinks);
  return rankConversations(conversations, query);
}

export async function openConversation(page: ChromeTab, conversationId?: string): Promise<void> {
  const homeAddress = "https://chatgpt.com/";
  const isNewConversation = conversationId == null;
  if (isNewConversation) {
    await openAddress(page, homeAddress);
    return;
  }

  const encodedConversationId = encodeURIComponent(conversationId);
  await openAddress(page, `${homeAddress}c/${encodedConversationId}`);
}

function readConversationLinks(): SidebarConversationRef[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const conversations: SidebarConversationRef[] = [];
  const links = Array.from(document.querySelectorAll('nav a[href^="/c/"]'));

  for (const link of links) {
    const href = link.getAttribute("href") ?? "";

    // The last non-empty path segment of `/c/<id>` is the conversation ID.
    const pathParts = href.split("/").filter((part) => part.length > 0);
    const id = pathParts.at(-1) ?? "";
    const isIdMissing = id.length == 0;
    if (isIdMissing) continue;

    // Collapsed DOM whitespace keeps sidebar titles stable.
    const title = (link.textContent ?? "").replace(/\s+/g, " ").trim();
    const isTitleMissing = title.length == 0;
    if (isTitleMissing) continue;

    const absoluteHref = new URL(href, location.origin).toString();
    conversations.push({ id, title, href: absoluteHref });
  }

  return conversations;
}

async function openAddress(page: ChromeTab, address: string): Promise<void> {
  const isAlreadyOpen = isMatchingAddress(page.url(), address);
  if (isAlreadyOpen) return;

  await page.goto(address);
}

function isMatchingAddress(currentUrl: string, address: string): boolean {
  const isExact = currentUrl == address;
  if (isExact) return true;

  const hasQuery = currentUrl.startsWith(`${address}?`);
  if (hasQuery) return true;

  return currentUrl.startsWith(`${address}#`);
}
