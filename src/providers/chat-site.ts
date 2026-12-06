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
  waitForReply(
    page: ChromeTab,
    previousReplies: readonly string[],
    timeoutMs: number,
    listener?: ReplyListener,
  ): Promise<string>;
  getThread(page: ChromeTab): Promise<PageTurn[]>;
}
