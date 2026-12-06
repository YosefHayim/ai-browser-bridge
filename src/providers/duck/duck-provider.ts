// Drives the signed-in Duck.ai page.
// It opens the conversation, sends the prompt, and reads the reply.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  chooseListedModel,
  type ListedChoiceMenu,
  stopOpenReply,
} from "@/providers/browser-chat.ts";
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

const duckStopControl = 'button[aria-label="Stop generating"]';

const duckModelMenu: ListedChoiceMenu = {
  selectedSelector: '[data-testid="model-picker-button"]',
  openSelectors: ['[data-testid="model-picker-button"]'],
  getNames: function getDuckModelNames(): string[] {
    // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
    // Keep every helper inline so no nested named function is rewritten during bundling.
    const names: string[] = [];
    const choiceNodes = document.querySelectorAll(
      '[role="menuitem"], [role="menuitemradio"], [role="option"]',
    );
    var shownName = "";
    var wasPreviousSpace = false;

    for (const choiceNode of choiceNodes) {
      const spacedName = choiceNode.textContent ?? "";

      shownName = "";
      wasPreviousSpace = false;

      for (const character of spacedName) {
        const isSpace = " \n\r\t\f\v\u00a0".includes(character);

        if (isSpace) {
          wasPreviousSpace = shownName.length > 0;
          continue;
        }

        if (wasPreviousSpace) shownName += " ";

        wasPreviousSpace = false;
        shownName += character;
      }

      const isShownNameBlank = shownName.length == 0;

      if (isShownNameBlank) continue;
      if (names.includes(shownName)) continue;

      names.push(shownName);
    }

    return names;
  },
  clickName: function clickDuckModel(choiceName: string): boolean {
    // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
    // Keep every helper inline so no nested named function is rewritten during bundling.
    const choiceNodes = document.querySelectorAll(
      '[role="menuitem"], [role="menuitemradio"], [role="option"]',
    );
    var shownName = "";
    var wasPreviousSpace = false;

    for (const choiceNode of choiceNodes) {
      const spacedName = choiceNode.textContent ?? "";

      shownName = "";
      wasPreviousSpace = false;

      for (const character of spacedName) {
        const isSpace = " \n\r\t\f\v\u00a0".includes(character);

        if (isSpace) {
          wasPreviousSpace = shownName.length > 0;
          continue;
        }

        if (wasPreviousSpace) shownName += " ";

        wasPreviousSpace = false;
        shownName += character;
      }

      if (shownName != choiceName) continue;
      if (choiceNode instanceof HTMLElement == false) continue;

      choiceNode.click();

      return true;
    }

    return false;
  },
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

  async chooseModel(page: ChromeTab, choiceName: string): Promise<void> {
    await chooseListedModel(page, duckModelMenu, this.label, choiceName);
  }

  async stopReply(page: ChromeTab): Promise<void> {
    await stopOpenReply(page, [duckStopControl], this.label);
  }
}

export const duck = new DuckProvider();
