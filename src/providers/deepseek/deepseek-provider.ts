// Drives the signed-in DeepSeek page.
// It opens the conversation, sends the prompt, and reads the reply.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ChatSite } from "@/providers/chat-site.ts";
import { sendPrompt } from "./deepseek-composer.ts";
import {
  listConversations,
  openConversation,
} from "./deepseek-conversations.ts";
import { getPageThread } from "./deepseek-page-thread.ts";
import { getFinishedReplies, waitForReply } from "./deepseek-reply-reader.ts";

export class DeepSeekProvider implements ChatSite {
  readonly id = "deepseek" as const;
  readonly homeUrl = "https://chat.deepseek.com/";
  readonly getReplies = getFinishedReplies;
  readonly getThread = getPageThread;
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
    // DeepSeek opens /sign_in until the account loads.
    const settleDelayMilliseconds = 300;
    const deadline = Date.now() + 4_000;

    while (Date.now() < deadline) {
      if (page.url().includes("/sign_in")) return false;

      const composerCount = await page.count(
        'textarea[placeholder="Message DeepSeek"], textarea[name="search"]',
      );

      const hasComposer = composerCount > 0;

      if (hasComposer) return true;

      await setTimeout(settleDelayMilliseconds);
    }

    return false;
  }
}
