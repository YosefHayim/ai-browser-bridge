// Drives the signed-in Arena Chat page.
// It opens the conversation, sends the prompt, and reads the reply.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { openChatAddress } from "@/providers/shared/conversation-url.ts";
import { stopOpenReply } from "@/providers/shared/stop-reply.ts";
import {
  type ChatSite,
  capitalizeSiteName,
  parseSiteId,
  type SiteId,
} from "@/providers/sites/chat-site.ts";
import { ARENA_COMPOSER_SELECTOR, sendPrompt } from "./arena-composer.ts";
import { listConversations, openConversation } from "./arena-conversations.ts";
import { getPageThread } from "./arena-page-thread.ts";
import {
  arenaStopControl,
  getFailure,
  getFinishedReplies,
  waitForReply,
} from "./arena-reply-reader.ts";
import { chooseArenaModel } from "./model-menu.ts";

export class ArenaProvider implements ChatSite {
  readonly homeUrl = "https://arena.ai/code/direct";
  readonly id: SiteId;
  readonly label: string;
  readonly getReplies = getFinishedReplies;
  readonly getFailure = getFailure;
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
    // Arena shows Log in until the Chat composer is on the page.
    const settleDelayMilliseconds = 300;
    const deadline = Date.now() + 4_000;

    while (Date.now() < deadline) {
      const composerCount = await page.count(ARENA_COMPOSER_SELECTOR);

      const hasComposer = composerCount > 0;

      if (hasComposer) {
        return true;
      }

      const loggedOut = await page.evaluate(isArenaLoginShowing);

      if (loggedOut == true) {
        return false;
      }

      await setTimeout(settleDelayMilliseconds);
    }

    return false;
  }

  async chooseModel(page: ChromeTab, choiceName: string): Promise<void> {
    await chooseArenaModel(page, choiceName);
  }

  async stopReply(page: ChromeTab): Promise<void> {
    await stopOpenReply(page, [arenaStopControl], this.label);
  }

  async openMode(page: ChromeTab, modeName: string): Promise<void> {
    const address = getArenaModeAddress(modeName);

    if (address == null) {
      throw new Error(`Could not choose ${modeName} on this Arena page.`);
    }

    await openChatAddress(page, address);
  }
}

function getArenaModeAddress(modeName: string): string | undefined {
  const lowered = modeName.trim().toLowerCase();

  switch (lowered) {
    case "direct":
      return "https://arena.ai/code/direct";
    case "battle":
      return "https://arena.ai/code";
    case "agent":
      return "https://arena.ai/agent";
    case "side-by-side":
      return "https://arena.ai/text/side-by-side";
    case "side by side":
      return "https://arena.ai/text/side-by-side";
    default:
      return undefined;
  }
}

export const arena = new ArenaProvider();

function isArenaLoginShowing(): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const loginControls = document.querySelectorAll("button, a");
  let controlName = "";
  let wasPreviousSpace = false;

  for (const loginControl of loginControls) {
    const spacedControlName = loginControl.textContent ?? "";

    controlName = "";
    wasPreviousSpace = false;

    for (const character of spacedControlName) {
      const isSpace = " \n\r\t\f\v\u00a0".includes(character);

      if (isSpace) {
        wasPreviousSpace = controlName.length > 0;
        continue;
      }

      if (wasPreviousSpace) {
        controlName += " ";
      }

      wasPreviousSpace = false;
      controlName += character;
    }

    if (controlName == "Log In") {
      return true;
    }

    if (controlName == "Log in") {
      return true;
    }

    if (controlName == "Sign up for free") {
      return true;
    }
  }

  return false;
}
