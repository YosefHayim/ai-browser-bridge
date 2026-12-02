// Drives the signed-in Claude page.
// It opens the conversation, sends the prompt, and reads the reply.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ChatSite } from "@/providers/chat-site.ts";
import { sendPrompt } from "./composer.ts";
import { listConversations, openConversation } from "./conversations.ts";
import { readPageThread } from "./page-thread.ts";
import { readFinishedReplies, waitForReply } from "./reply-reader.ts";

export class ClaudeProvider implements ChatSite {
  readonly id = "claude" as const;
  readonly homeUrl = "https://claude.ai/";
  readonly readReplies = readFinishedReplies;
  readonly readThread = readPageThread;
  readonly openConversation: typeof openConversation;
  readonly listConversations: typeof listConversations;
  readonly sendPrompt: typeof sendPrompt;
  readonly waitForReply: typeof waitForReply;

  constructor() {
    this.openConversation = openConversation;
    this.listConversations = listConversations;
    this.sendPrompt = sendPrompt;
    this.waitForReply = waitForReply;
  }

  async isSignedIn(page: ChromeTab): Promise<boolean> {
    const loggedOut = await page.count('a[href*="/login"]');

    const isLoggedOut = loggedOut > 0;

    if (isLoggedOut) return false;

    const composerCount = await page.count('[data-testid="chat-input"]');

    return composerCount > 0;
  }
}
