// Stands in for the ChatGPT page in the local MCP test.
// It records which conversation was opened and returns a fixed reply.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import { openConversation } from "@/providers/chatgpt/chatgpt-conversations.ts";
import type { ChatGptPage } from "@/providers/chatgpt/chatgpt-provider.ts";
import {
  pickSiteLabel,
  type SidebarConversation,
} from "@/providers/sites/chat-site.ts";

export class RecordingProvider implements ChatGptPage {
  readonly id = "chatgpt" as const;
  readonly label = pickSiteLabel(this.id);
  readonly homeUrl = "https://chatgpt.com/";
  readonly opened: Array<{ conversationId?: string; startNew?: boolean }> = [];
  private turn = 0;

  async isSignedIn(): Promise<boolean> {
    return true;
  }

  async openConversation(
    page: ChromeTab,
    conversationId?: string,
    startNew?: boolean,
  ): Promise<void> {
    const openedTurn: { conversationId?: string; startNew?: boolean } = {};
    if (conversationId != null) openedTurn.conversationId = conversationId;
    if (startNew != null) openedTurn.startNew = startNew;
    this.opened.push(openedTurn);
    await openConversation(page, conversationId, startNew);
  }

  async listConversations(): Promise<SidebarConversation[]> {
    return [];
  }

  async sendPrompt(page: ChromeTab, prompt: string): Promise<void> {
    await page.fill([], prompt);
  }

  async listComposerChoices(): Promise<string[]> {
    return [];
  }

  async chooseComposerChoice(): Promise<void> {}

  async chooseModel(): Promise<void> {}

  async stopReply(): Promise<void> {}

  async getReplies(): Promise<string[]> {
    return [];
  }

  async getThread(): Promise<[]> {
    return [];
  }

  async waitForReply(
    page: ChromeTab,
    _previousReplies: readonly string[],
    _timeoutMs: number,
    listener?: ReplyListener,
  ): Promise<string> {
    this.turn += 1;
    if (this.turn == 1) {
      await listener?.receive("Hello");
      await listener?.receive("Hello there");
      await page.goto("https://chatgpt.com/c/kept");
      return "Hello there";
    }

    if (this.turn == 2) return "Still here";

    await page.goto("https://chatgpt.com/c/fresh");
    return "Fresh";
  }

  async openPluginsPage(): Promise<void> {}
}
