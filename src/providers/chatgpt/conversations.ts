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
  function createConversationRef(link: Element): SidebarConversationRef | null {
    const href = link.getAttribute("href") ?? "";

    // The last non-empty path segment of `/c/<id>` is the conversation ID.
    const pathParts = href.split("/").filter(isNonEmptyPart);
    const id = pathParts.at(-1) ?? "";
    const isIdMissing = id.length == 0;
    if (isIdMissing) return null;

    // Collapsed DOM whitespace keeps sidebar titles stable.
    const title = (link.textContent ?? "").replace(/\s+/g, " ").trim();
    const isTitleMissing = title.length == 0;
    if (isTitleMissing) return null;

    const absoluteHref = new URL(href, location.origin).toString();
    return { id, title, href: absoluteHref };
  }

  function isConversationRef(
    candidate: SidebarConversationRef | null,
  ): candidate is SidebarConversationRef {
    return candidate != null;
  }

  function isNonEmptyPart(part: string): boolean {
    return part.length > 0;
  }

  const links = Array.from(document.querySelectorAll('nav a[href^="/c/"]'));
  return links.map(createConversationRef).filter(isConversationRef);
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
