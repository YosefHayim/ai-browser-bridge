// Drives the signed-in Gemini page.
// It opens the conversation, sends the prompt, and reads the reply.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import type { SidebarConversation } from "@/providers/chat-site.ts";
import type { PageTurn } from "@/providers/chatgpt/page-thread.ts";
import { sendPrompt } from "./composer.ts";
import { listConversations, openConversation } from "./conversations.ts";
import { readPageThread } from "./page-thread.ts";
import { readSettledReplies, waitForReply } from "./reply-reader.ts";

export class GeminiProvider {
  readonly id = "gemini" as const;
  readonly homeUrl = "https://gemini.google.com/";

  async isSignedIn(page: ChromeTab): Promise<boolean> {
    const loggedOut = await page.count('button:has-text("Sign in")');

    if (loggedOut > 0) return false;

    const composerCount = await page.count(
      '[aria-label="Enter a prompt for Gemini"]',
    );

    return composerCount > 0;
  }

  async openConversation(
    page: ChromeTab,
    conversationId?: string,
    startNew = false,
  ): Promise<void> {
    await openConversation(page, conversationId, startNew);
  }

  async listConversations(
    page: ChromeTab,
    query?: string,
  ): Promise<SidebarConversation[]> {
    return await listConversations(page, query);
  }

  async sendPrompt(page: ChromeTab, prompt: string): Promise<void> {
    await sendPrompt(page, prompt);
  }

  async readReplies(page: ChromeTab): Promise<string[]> {
    return await readSettledReplies(page);
  }

  async waitForReply(
    page: ChromeTab,
    previousReplies: readonly string[],
    timeoutMs: number,
    listener?: ReplyListener,
  ): Promise<string> {
    return await waitForReply(page, previousReplies, timeoutMs, listener);
  }

  async readThread(page: ChromeTab): Promise<PageTurn[]> {
    return await readPageThread(page);
  }
}
