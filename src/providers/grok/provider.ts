// Drives the signed-in Grok page.
// It opens the conversation, sends the prompt, and reads the reply.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ChatSite } from "@/providers/chat-site.ts";
import { sendPrompt } from "./composer.ts";
import { listConversations, openConversation } from "./conversations.ts";
import { readPageThread } from "./page-thread.ts";
import { readFinishedReplies, waitForReply } from "./reply-reader.ts";

export class GrokProvider implements ChatSite {
  readonly id = "grok" as const;
  readonly homeUrl = "https://grok.com/";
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
    // Grok paints Sign in first, then replaces it once the account loads.
    const settleDelayMilliseconds = 300;
    const deadline = Date.now() + 4_000;

    while (Date.now() < deadline) {
      const loggedOut = await page.count(
        'a[href*="/sign-in"], button:has-text("Sign in")',
      );
      const composerCount = await page.count('[aria-label="Message Grok"]');

      const isSignedIn = loggedOut == 0 && composerCount > 0;

      if (isSignedIn) return true;

      await setTimeout(settleDelayMilliseconds);
    }

    return false;
  }
}
