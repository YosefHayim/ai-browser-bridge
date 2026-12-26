// Drives the signed-in Duck.ai page.
// It opens the conversation, sends the prompt, and reads the reply.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  chooseListedModel,
  clickListedModel,
  getListedModelNames,
  type ListedChoiceMenu,
} from "@/providers/shared/choice-menu.ts";
import { stopOpenReply } from "@/providers/shared/stop-reply.ts";
import {
  type ChatSite,
  capitalizeSiteName,
  parseSiteId,
  type SiteId,
} from "@/providers/sites/chat-site.ts";
import { sendPrompt } from "./duck-composer.ts";
import { listConversations, openConversation } from "./duck-conversations.ts";
import { getPageThread } from "./duck-page-thread.ts";
import { getFinishedReplies, waitForReply } from "./duck-reply-reader.ts";

const duckStopControl = 'button[aria-label="Stop generating"]';

const duckModelMenu: ListedChoiceMenu = {
  selectedSelector: '[data-testid="model-picker-button"]',
  openSelectors: ['[data-testid="model-picker-button"]'],
  choiceSelector: '[role="menuitem"], [role="menuitemradio"], [role="option"]',
  getNames: getListedModelNames,
  clickName: clickListedModel,
};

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
    this.id = parseSiteId(this.homeUrl);
    this.label = capitalizeSiteName(this.id);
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

      if (hasComposer) {
        return true;
      }

      await setTimeout(settleDelayMilliseconds);
    }

    return false;
  }

  async chooseModel(page: ChromeTab, choiceName: string): Promise<void> {
    await chooseListedModel(page, duckModelMenu, this.label, choiceName);
  }

  async stopReply(page: ChromeTab): Promise<void> {
    await stopOpenReply(page, [duckStopControl], this.label);
  }
}

export const duck = new DuckProvider();
