// Drives the signed-in Arena Chat page.
// It opens the conversation, sends the prompt, and reads the reply.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ChatSite } from "@/providers/chat-site.ts";
import { arenaComposerSelector, sendPrompt } from "./composer.ts";
import { listConversations, openConversation } from "./conversations.ts";
import { readPageThread } from "./page-thread.ts";
import { readFinishedReplies, waitForReply } from "./reply-reader.ts";

export class ArenaProvider implements ChatSite {
  readonly id = "arena" as const;
  readonly homeUrl = "https://arena.ai/code/direct";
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
    // Arena shows Log in until the Chat composer is on the page.
    const settleDelayMilliseconds = 300;
    const deadline = Date.now() + 4_000;

    while (Date.now() < deadline) {
      const composerCount = await page.count(arenaComposerSelector);

      const hasComposer = composerCount > 0;

      if (hasComposer) return true;

      const loggedOut = await page.evaluate(arenaLoginIsShowing);

      if (loggedOut == true) return false;

      await setTimeout(settleDelayMilliseconds);
    }

    return false;
  }
}

function arenaLoginIsShowing(): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const nodes = document.querySelectorAll("button, a");
  var text = "";
  var wasPreviousSpace = false;

  for (const node of nodes) {
    const rawText = node.textContent ?? "";

    text = "";
    wasPreviousSpace = false;

    for (const character of rawText) {
      const isSpace = " \n\r\t\f\v\u00a0".includes(character);

      if (isSpace) {
        wasPreviousSpace = text.length > 0;
        continue;
      }

      if (wasPreviousSpace) text += " ";

      wasPreviousSpace = false;
      text += character;
    }

    if (text == "Log In") return true;
    if (text == "Log in") return true;
    if (text == "Sign up for free") return true;
  }

  return false;
}
