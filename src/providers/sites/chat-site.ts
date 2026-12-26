// Names the page methods ask, thread, and the conversation list share.
// Each site implements this, and an omitted name stays ChatGPT.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";

export interface SidebarConversation {
  id: string;
  title: string;
  href: string;
  score?: number;
}

export type SiteId =
  | "chatgpt"
  | "claude"
  | "gemini"
  | "grok"
  | "perplexity"
  | "deepseek"
  | "duck"
  | "arena";

export interface ChatSite {
  id: SiteId;
  label: string;
  homeUrl: string;
  isSignedIn(page: ChromeTab): Promise<boolean>;
  openConversation(
    page: ChromeTab,
    conversationId?: string,
    startNew?: boolean,
  ): Promise<void>;
  listConversations(
    page: ChromeTab,
    query?: string,
  ): Promise<SidebarConversation[]>;
  sendPrompt(page: ChromeTab, prompt: string): Promise<void>;
  getReplies(page: ChromeTab): Promise<string[]>;
  // The site's own message when it will not answer, or null.
  getFailure?(page: ChromeTab): Promise<string | null>;
  waitForReply(
    page: ChromeTab,
    previousReplies: readonly string[],
    timeoutMs: number,
    listener?: ReplyListener,
    failureBeforeSend?: string | null,
  ): Promise<string>;
  getThread(page: ChromeTab): Promise<PageTurn[]>;
  chooseModel?(page: ChromeTab, choiceName: string): Promise<void>;
  chooseReasoning?(page: ChromeTab, levelName: string): Promise<void>;
  stopReply?(page: ChromeTab): Promise<void>;
  openMode?(page: ChromeTab, modeName: string): Promise<void>;
}

const knownSiteIds: readonly SiteId[] = [
  "chatgpt",
  "claude",
  "gemini",
  "grok",
  "perplexity",
  "deepseek",
  "duck",
  "arena",
];

// The site name is the host name after https:// and before the dots.
// www.perplexity.ai is perplexity. chat.deepseek.com is deepseek.
function parseSiteName(homeUrl: string): string {
  const hostNames = new URL(homeUrl).hostname.split(".");
  const firstHostName = hostNames[0];
  const nextHostName = hostNames[1];

  if (firstHostName == null || firstHostName.length == 0) {
    throw new Error(`No chat site matches ${homeUrl}.`);
  }

  const isSharedHostPrefix = firstHostName == "www" || firstHostName == "chat";
  const hasProductHostName =
    nextHostName != null && nextHostName != "com" && nextHostName != "ai";

  if (isSharedHostPrefix && hasProductHostName) {
    return nextHostName;
  }

  return firstHostName;
}

export function parseSiteId(homeUrl: string): SiteId {
  const siteName = parseSiteName(homeUrl);

  for (const knownSiteId of knownSiteIds) {
    if (knownSiteId == siteName) {
      return knownSiteId;
    }
  }

  throw new Error(`No chat site matches ${homeUrl}.`);
}

export function capitalizeSiteName(siteName: string): string {
  const firstLetter = siteName.slice(0, 1).toUpperCase();
  const remainingLetters = siteName.slice(1).toLowerCase();

  return `${firstLetter}${remainingLetters}`;
}
