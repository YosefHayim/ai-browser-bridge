// Drives the signed-in Gemini page.
// It opens the conversation, sends the prompt, and reads the reply.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ChatSite } from "@/providers/chat-site.ts";
import { sendPrompt } from "./composer.ts";
import { listConversations, openConversation } from "./conversations.ts";
import { readPageThread } from "./page-thread.ts";
import { readFinishedReplies, waitForReply } from "./reply-reader.ts";

export class GeminiProvider implements ChatSite {
  readonly id = "gemini" as const;
  readonly homeUrl = "https://gemini.google.com/";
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
    const loggedOut = await page.count('button:has-text("Sign in")');

    const isLoggedOut = loggedOut > 0;

    if (isLoggedOut) return false;

    const composerCount = await page.count(
      '[aria-label="Enter a prompt for Gemini"]',
    );

    return composerCount > 0;
  }
}
