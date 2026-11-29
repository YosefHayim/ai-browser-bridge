import type { ChromeTab } from "@/browser/browser-controller.ts";

export interface SidebarConversationRef {
  id: string;
  title: string;
  href: string;
  score?: number;
}

export interface ChatWebProvider {
  id: "chatgpt";
  homeUrl: string;
  isSignedIn(page: ChromeTab): Promise<boolean>;
  openConversation(page: ChromeTab, conversationId?: string): Promise<void>;
  listConversations(page: ChromeTab, query?: string): Promise<SidebarConversationRef[]>;
  sendPrompt(page: ChromeTab, prompt: string): Promise<void>;
  readReplies(page: ChromeTab): Promise<string[]>;
  waitForReply(page: ChromeTab, previousCount: number, timeoutMs: number): Promise<string>;
  openConnectorSettings(page: ChromeTab): Promise<void>;
}
