// Drives the signed-in Duck.ai page.
// It opens the conversation, sends the prompt, and reads the reply.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  type ChatSite,
  pickSiteId,
  pickSiteLabel,
  type SiteId,
} from "@/providers/chat-site.ts";
import { sendPrompt } from "./duck-composer.ts";
import { listConversations, openConversation } from "./duck-conversations.ts";
import { getPageThread } from "./duck-page-thread.ts";
import { getFinishedReplies, waitForReply } from "./duck-reply-reader.ts";

export class DuckProvider implements ChatSite {
  readonly homeUrl = "https://duck.ai/chat";
  readonly id: SiteId;
  readonly label: string;
  readonly getReplies = getFinishedReplies;
  readonly getThread = getPageThread;
  readonly openConversation: typeof openConversation;
  readonly listConversations: typeof listConversations;
  readonly sendPrompt: typeof sendPrompt;
  readonly waitForReply: typeof waitForReply;

  constructor() {
    this.id = pickSiteId(this.homeUrl);
    this.label = pickSiteLabel(this.id);
    this.openConversation = openConversation;
    this.listConversations = listConversations;
    this.sendPrompt = sendPrompt;
    this.waitForReply = waitForReply;
  }

  async isSignedIn(page: ChromeTab): Promise<boolean> {
    // Duck.ai can answer without an account once the composer is on the page.
    const settleDelayMilliseconds = 300;
    const deadline = Date.now() + 4_000;

    while (Date.now() < deadline) {
      const composerCount = await page.count('textarea[name="user-prompt"]');

      const hasComposer = composerCount > 0;

      if (hasComposer) return true;

      await setTimeout(settleDelayMilliseconds);
    }

    return false;
  }
}

export const duck = new DuckProvider();
