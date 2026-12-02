// Drives the signed-in Grok page.
// It opens the conversation, sends the prompt, and reads the reply.

import { setTimeout as delay } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import type { SidebarConversation } from "@/providers/chat-site.ts";
import type { PageTurn } from "@/providers/chatgpt/page-thread.ts";
import { sendPrompt } from "./composer.ts";
import { listConversations, openConversation } from "./conversations.ts";
import { readPageThread } from "./page-thread.ts";
import { readSettledReplies, waitForReply } from "./reply-reader.ts";

export class GrokProvider {
  readonly id = "grok" as const;
  readonly homeUrl = "https://grok.com/";

  async isSignedIn(page: ChromeTab): Promise<boolean> {
    // Grok paints Sign in first, then replaces it once the account loads.
    const settleDelayMilliseconds = 300;
    const deadline = Date.now() + 4_000;

    while (Date.now() < deadline) {
      const loggedOut = await page.count(
        'a[href*="/sign-in"], button:has-text("Sign in")',
      );
      const composerCount = await page.count('[aria-label="Message Grok"]');

      if (loggedOut == 0 && composerCount > 0) return true;

      await delay(settleDelayMilliseconds);
    }

    return false;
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
