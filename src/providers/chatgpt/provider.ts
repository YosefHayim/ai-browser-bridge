import type { ChromeTab } from "@/browser/browser-controller.ts";
import type { ChatWebProvider, SidebarConversationRef } from "@/providers/types.ts";
import { sendPrompt } from "./composer.ts";
import { listConversations, openConversation } from "./conversations.ts";
import { readReplies, waitForReply } from "./reply-reader.ts";

export class ChatGptProvider implements ChatWebProvider {
  readonly id = "chatgpt" as const;
  readonly homeUrl = "https://chatgpt.com/";

  async isSignedIn(page: ChromeTab): Promise<boolean> {
    const isHomePage = page.url().startsWith(this.homeUrl);
    if (isHomePage == false) return false;

    const conversationCount = await page.count('nav a[href^="/c/"]');
    return conversationCount > 0;
  }

  async openConversation(page: ChromeTab, conversationId?: string): Promise<void> {
    await openConversation(page, conversationId);
  }

  async listConversations(page: ChromeTab, query?: string): Promise<SidebarConversationRef[]> {
    return await listConversations(page, query);
  }

  async sendPrompt(page: ChromeTab, prompt: string): Promise<void> {
    await sendPrompt(page, prompt);
  }

  async readReplies(page: ChromeTab): Promise<string[]> {
    return await readReplies(page);
  }

  async waitForReply(page: ChromeTab, previousCount: number, timeoutMs: number): Promise<string> {
    return await waitForReply(page, previousCount, timeoutMs);
  }

  async openConnectorSettings(page: ChromeTab): Promise<void> {
    await page.goto("https://chatgpt.com/#settings/connectors");
  }
}
