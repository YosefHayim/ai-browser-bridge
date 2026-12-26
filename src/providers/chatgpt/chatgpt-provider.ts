// Drives the signed-in ChatGPT page.
// It opens the conversation, sets the page's model when asked, and reads the reply.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import { getSavedAnswerProgress } from "@/providers/chatgpt/saved-conversation/answer-progress.ts";
import { stopOpenReply } from "@/providers/shared-page/stop-reply.ts";
import {
  pickSiteId,
  pickSiteLabel,
  type SidebarConversation,
} from "@/providers/sites/chat-site.ts";
import { sendPrompt } from "./chatgpt-composer.ts";
import {
  listConversations,
  openConversation,
} from "./chatgpt-conversations.ts";
import { getPageThread, type PageTurn } from "./chatgpt-page-thread.ts";
import { getSettledReplies, waitForReply } from "./chatgpt-reply-reader.ts";
import {
  type ComposerMenu,
  chooseComposerOption,
  getComposerMenu,
} from "./composer-menu.ts";
import { markShownFailedReplies } from "./failed-reply.ts";

const chatGptStopControl = [
  'button[aria-label="Stop generating"]',
  'button[aria-label="Stop streaming"]',
  'button[aria-label*="Stop" i]',
  'button[data-testid="stop-button"]',
].join(", ");

export interface ChatGptPage {
  id: "chatgpt";
  label: string;
  homeUrl: string;
  isSignedIn(page: ChromeTab): Promise<boolean>;
  openConversation(
    page: ChromeTab,
    conversationId?: string,
    startNew?: boolean,
  ): Promise<void>;
  listConversations(
    page: ChromeTab,
    query?: string,
  ): Promise<SidebarConversation[]>;
  sendPrompt(page: ChromeTab, prompt: string): Promise<void>;
  listComposerChoices(page: ChromeTab, menu: ComposerMenu): Promise<string[]>;
  chooseComposerChoice(
    page: ChromeTab,
    menu: ComposerMenu,
    choiceName: string,
  ): Promise<void>;
  chooseModel(page: ChromeTab, choiceName: string): Promise<void>;
  stopReply(page: ChromeTab): Promise<void>;
  getReplies(page: ChromeTab): Promise<string[]>;
  getThread(page: ChromeTab): Promise<PageTurn[]>;
  waitForReply(
    page: ChromeTab,
    previousReplies: readonly string[],
    timeoutMs: number,
    listener?: ReplyListener,
  ): Promise<string>;
  // Whether ChatGPT's saved copy says the newest answer is finished.
  isAnswerOver?(page: ChromeTab): Promise<boolean>;
}

export class ChatGptProvider implements ChatGptPage {
  readonly homeUrl = "https://chatgpt.com/";
  readonly id: "chatgpt";
  readonly label: string;
  readonly getReplies = getSettledReplies;
  readonly getThread = getPageThread;
  readonly listComposerChoices = getComposerMenu;
  readonly chooseComposerChoice = chooseComposerOption;
  readonly openConversation: typeof openConversation;
  readonly listConversations: typeof listConversations;
  readonly waitForReply: typeof waitForReply;

  constructor() {
    const siteId = pickSiteId(this.homeUrl);

    if (siteId != "chatgpt") {
      throw new Error(`No chat site matches ${this.homeUrl}.`);
    }

    this.id = siteId;
    this.label = pickSiteLabel(siteId);
    this.openConversation = openConversation;
    this.listConversations = listConversations;
    this.waitForReply = waitForReply;
  }

  async isSignedIn(page: ChromeTab): Promise<boolean> {
    const isHomePage = page.url().startsWith(this.homeUrl);

    if (isHomePage == false) {
      return false;
    }

    const conversationCount = await page.count('nav a[href^="/c/"]');

    return conversationCount > 0;
  }

  async chooseModel(page: ChromeTab, choiceName: string): Promise<void> {
    await this.chooseComposerChoice(page, "model", choiceName);
  }

  async sendPrompt(page: ChromeTab, prompt: string): Promise<void> {
    // An error already on the page belongs to an older prompt, so the reply wait skips it.
    await markShownFailedReplies(page);
    await sendPrompt(page, prompt);
  }

  async isAnswerOver(page: ChromeTab): Promise<boolean> {
    const answerProgress = await getSavedAnswerProgress(page);

    return answerProgress == "over";
  }

  async stopReply(page: ChromeTab): Promise<void> {
    await stopOpenReply(page, [chatGptStopControl], this.label);
  }
}

export const chatgpt = new ChatGptProvider();
