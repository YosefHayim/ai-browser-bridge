// Drives the signed-in ChatGPT page.
// It opens the conversation, sets the page's model when asked, and reads the reply.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import type { SidebarConversation } from "@/providers/chat-site.ts";
import { sendPrompt } from "./composer.ts";
import {
  type ComposerMenu,
  chooseComposerOption,
  readComposerMenu,
} from "./composer-menu.ts";
import { listConversations, openConversation } from "./conversations.ts";
import { type PageTurn, readPageThread } from "./page-thread.ts";
import { readSettledReplies, waitForReply } from "./reply-reader.ts";

export interface ChatGptPage {
  id: "chatgpt";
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
  getReplies(page: ChromeTab): Promise<string[]>;
  getThread(page: ChromeTab): Promise<PageTurn[]>;
  waitForReply(
    page: ChromeTab,
    previousReplies: readonly string[],
    timeoutMs: number,
    listener?: ReplyListener,
  ): Promise<string>;
  openPluginsPage(page: ChromeTab): Promise<void>;
}

export class ChatGptProvider implements ChatGptPage {
  readonly id = "chatgpt" as const;
  readonly homeUrl = "https://chatgpt.com/";
  readonly getReplies = readSettledReplies;
  readonly getThread = readPageThread;
  readonly listComposerChoices = readComposerMenu;
  readonly chooseComposerChoice = chooseComposerOption;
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
    const isHomePage = page.url().startsWith(this.homeUrl);

    if (isHomePage == false) return false;

    const conversationCount = await page.count('nav a[href^="/c/"]');

    return conversationCount > 0;
  }

  async openPluginsPage(page: ChromeTab): Promise<void> {
    await page.goto("https://chatgpt.com/plugins");
  }
}
