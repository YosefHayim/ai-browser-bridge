// One browser chat for the sites whose sidebar, composer, replies, and
// composer tools differ by address, selectors, and the page functions.
// Spawn it with those pieces. A subclass cannot own the page functions:
// Playwright copies the function source into the page.
// ChatGPT's plus menu, Duck.ai's radio menu, and Arena's mode stay their
// own files. The five sites share getListedModelNames and clickListedModel
// and differ by choiceSelector. Arena still writes its own page functions
// because it reads the mono span. Those steps are not this tool list.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { AskTools } from "@/chat/ask-chatgpt.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import {
  getAnswerWordsFromPage,
  tidyAnswerWords,
} from "@/providers/shared/answer-words-reader.ts";
import type {
  BrowserChatAddress,
  BrowserChatComposer,
  BrowserChatDescription,
  BrowserChatReading,
  BrowserChatSearch,
  BrowserChatSignIn,
  BrowserChatTools,
} from "@/providers/shared/browser-chat-description.ts";
import {
  chooseListedModel,
  type ListedChoiceMenu,
} from "@/providers/shared/choice-menu.ts";
import {
  chooseEffortLevel,
  type EffortMenu,
} from "@/providers/shared/choose-effort.ts";
import {
  chooseComposerTools,
  setMenuOpen,
  TOOL_SHOWN_PAUSE_MILLISECONDS,
  TOOL_SHOWN_WAIT_MILLISECONDS,
} from "@/providers/shared/composer-tools.ts";
import {
  openChatAddress,
  parsePathSegment,
} from "@/providers/shared/conversation-url.ts";
import { collapsePageWords } from "@/providers/shared/page-text.ts";
import { rankConversations } from "@/providers/shared/rank-conversation-titles.ts";
import {
  type FailureReading,
  getPageFailure,
  getSettledReplies,
  waitForSettledReply,
} from "@/providers/shared/settled-replies.ts";
import {
  type SidebarLink,
  waitForSearchBox,
  waitForSettledLinks,
  waitForSidebarLinks,
} from "@/providers/shared/sidebar-links.ts";
import { stopOpenReply } from "@/providers/shared/stop-reply.ts";
import {
  type ChatSite,
  capitalizeSiteName,
  parseSiteId,
  type SidebarConversation,
  type SiteId,
} from "@/providers/sites/chat-site.ts";

// The site search answers as you type, so wait before the first read.
const SEARCH_FIRST_WAIT_MILLISECONDS = 1_200;

export class BrowserChat implements ChatSite {
  readonly homeUrl: string;
  readonly id: SiteId;
  readonly label: string;
  private readonly address: BrowserChatAddress;
  private readonly composer: BrowserChatComposer;
  private readonly signIn: BrowserChatSignIn;
  private readonly reading: BrowserChatReading;
  private readonly tools: BrowserChatTools | undefined;
  private readonly modelMenu: ListedChoiceMenu | undefined;
  private readonly effortMenu: EffortMenu | undefined;
  private readonly search: BrowserChatSearch | undefined;

  constructor(browserChat: BrowserChatDescription) {
    this.homeUrl = browserChat.homeUrl;
    this.id = parseSiteId(this.homeUrl);
    this.label = capitalizeSiteName(this.id);
    this.address = browserChat.address;
    this.composer = browserChat.composer;
    this.signIn = browserChat.signIn;
    this.reading = browserChat.reading;
    this.tools = browserChat.tools;
    this.modelMenu = browserChat.modelMenu;
    this.effortMenu = browserChat.effortMenu;
    this.search = browserChat.search;
  }

  async listConversations(
    page: ChromeTab,
    query?: string,
  ): Promise<SidebarConversation[]> {
    const hasQuery = query != null && query.trim().length > 0;

    if (hasQuery && this.search != null) {
      // The site ranks its own matches, so keep its order.
      const foundLinks = await this.searchSite(page, this.search, query);

      return this.parseConversationsFromLinks(foundLinks);
    }

    const links = await waitForSidebarLinks(page, this.address.sidebarSelector);
    const conversations = this.parseConversationsFromLinks(links);

    return rankConversations(conversations, query);
  }

  private parseConversationsFromLinks(
    links: readonly SidebarLink[],
  ): SidebarConversation[] {
    const conversations: SidebarConversation[] = [];

    for (const link of links) {
      const conversation = this.parseConversationFromLink(
        link.href,
        link.title,
      );

      if (conversation == null) {
        continue;
      }

      conversations.push(conversation);
    }

    return conversations;
  }

  private async searchSite(
    page: ChromeTab,
    siteSearch: BrowserChatSearch,
    query: string,
  ): Promise<SidebarLink[]> {
    const opened = await page.clickFirst([siteSearch.openSelector]);

    if (opened == false) {
      throw new Error(`Could not open ${this.label} search.`);
    }

    try {
      await waitForSearchBox(page, siteSearch.queryInputSelector);

      const typed = await page.fill([siteSearch.queryInputSelector], query);

      if (typed == false) {
        throw new Error(`Could not type in ${this.label} search.`);
      }

      await setTimeout(SEARCH_FIRST_WAIT_MILLISECONDS);

      return await waitForSettledLinks(page, siteSearch.getFoundLinks);
    } finally {
      await page.pressEscape();
    }
  }

  async openConversation(
    page: ChromeTab,
    conversationId?: string,
    startNew = false,
  ): Promise<void> {
    const isNewChat = startNew;

    if (isNewChat) {
      await openChatAddress(page, this.address.newChatUrl);
      return;
    }

    const hasConversationId =
      conversationId != null && conversationId.length > 0;

    if (hasConversationId) {
      const fromUrl = this.parseConversationId(conversationId);

      if (fromUrl != null) {
        const marker = this.findAddressMarker(conversationId);
        const address = `${this.address.origin}${marker}${encodeURIComponent(fromUrl)}`;

        await openChatAddress(page, address);
        return;
      }

      const isWebAddress =
        conversationId.startsWith("https://") ||
        conversationId.startsWith("http://");

      if (isWebAddress) {
        await openChatAddress(page, conversationId);
        return;
      }

      const marker = this.findAddressMarker(conversationId);
      const address = `${this.address.origin}${marker}${encodeURIComponent(conversationId)}`;

      await openChatAddress(page, address);
      return;
    }

    const isAlreadyOpen = this.isConversationAlreadyOpen(page);

    if (isAlreadyOpen) {
      return;
    }

    await openChatAddress(page, this.address.newChatUrl);
  }

  parseConversationId(conversationUrl: string): string | undefined {
    for (const marker of this.address.conversationMarkers) {
      const conversationId = parsePathSegment(conversationUrl, marker);

      if (conversationId != null) {
        return conversationId;
      }
    }

    return undefined;
  }

  parseConversationFromLink(
    href: string,
    sidebarTitle: string,
  ): SidebarConversation | undefined {
    const fromUrl = this.parseConversationId(href);

    if (fromUrl == null) {
      return undefined;
    }

    const title = collapsePageWords(sidebarTitle);
    const isTitleMissing = title.length == 0;

    if (isTitleMissing) {
      return undefined;
    }

    return {
      id: fromUrl,
      title,
      href: new URL(href, this.address.origin).toString(),
    };
  }

  async sendPrompt(page: ChromeTab, prompt: string): Promise<void> {
    const sendPrompt = this.composer.sendPrompt;

    if (sendPrompt != null) {
      await sendPrompt(page, prompt);
      return;
    }

    const fillSelectors = this.composer.fillSelectors;
    const sendSelectors = this.composer.sendSelectors;
    const isComposerMissing = fillSelectors == null || sendSelectors == null;

    if (isComposerMissing) {
      throw new Error(`${this.label} composer was not found.`);
    }

    const didFill = await page.fill(fillSelectors, prompt);
    const isBoxMissing = didFill == false;

    if (isBoxMissing) {
      throw new Error(`${this.label} composer was not found.`);
    }

    const didSubmit = await page.clickFirst(sendSelectors);

    if (didSubmit == false) {
      await page.pressEnter();
    }
  }

  async isSignedIn(page: ChromeTab): Promise<boolean> {
    const waitMilliseconds = this.signIn.waitMilliseconds ?? 0;
    const deadline = Date.now() + waitMilliseconds;
    let keepLooking = true;

    while (keepLooking) {
      const isSignedOutAddress = this.isSignedOutAddress(page);

      if (isSignedOutAddress) {
        return false;
      }

      const loggedOutCount = await this.countSignedOut(page);
      const composerCount = await page.count(this.signIn.readySelector);
      const isReady = loggedOutCount == 0 && composerCount > 0;

      if (isReady) {
        return true;
      }

      // A login control is already on the page. Waiting will not sign the user in.
      if (loggedOutCount > 0) {
        return false;
      }

      const isImmediateCheck = waitMilliseconds == 0;

      if (isImmediateCheck) {
        return false;
      }

      keepLooking = Date.now() < deadline;

      if (keepLooking) {
        await setTimeout(300);
      }
    }

    return false;
  }

  getReplies(page: ChromeTab): Promise<string[]> {
    return getSettledReplies(page, this.reading.replies);
  }

  waitForReply(
    page: ChromeTab,
    previousReplies: readonly string[],
    timeoutMs: number,
    listener?: ReplyListener,
    failureBeforeSend?: string | null,
  ): Promise<string> {
    let failureReading: FailureReading | undefined;

    if (this.reading.failure != null) {
      failureReading = {
        getInPage: this.reading.failure,
        shownBeforeSend: failureBeforeSend,
      };
    }

    return waitForSettledReply(
      page,
      this.reading.replies,
      previousReplies,
      timeoutMs,
      listener,
      this.label,
      failureReading,
      this.composer.stopSelectors,
    );
  }

  getFailure(page: ChromeTab): Promise<string | null> {
    return getPageFailure(page, this.reading.failure);
  }

  async getThread(page: ChromeTab): Promise<PageTurn[]> {
    const listedTurns = await getAnswerWordsFromPage(page, this.reading.turns);
    const turns: PageTurn[] = [];

    for (const turn of listedTurns) {
      const tidyTurn = tidyAnswerWords(turn.text);
      const isEmpty = tidyTurn.length == 0;

      if (isEmpty) {
        continue;
      }

      turns.push({ speaker: turn.speaker, text: tidyTurn });
    }

    return turns;
  }

  async chooseModel(page: ChromeTab, choiceName: string): Promise<void> {
    const modelMenu = this.modelMenu;

    if (modelMenu == null) {
      throw new Error(`${this.label} ask does not take --model.`);
    }

    await chooseListedModel(page, modelMenu, this.label, choiceName);
  }

  async chooseReasoning(page: ChromeTab, levelName: string): Promise<void> {
    const effortMenu = this.effortMenu;

    if (effortMenu == null) {
      throw new Error(`${this.label} ask does not take --reasoning.`);
    }

    await chooseEffortLevel(page, effortMenu, this.label, levelName);
  }

  async stopReply(page: ChromeTab): Promise<void> {
    await stopOpenReply(page, this.composer.stopSelectors, this.label);
  }

  async chooseTools(page: ChromeTab, asked: AskTools): Promise<void> {
    const tools = this.tools;

    if (tools == null) {
      return;
    }

    await chooseComposerTools(page, asked, { tools, siteLabel: this.label });
  }

  async prepareFileField(page: ChromeTab): Promise<void> {
    const fileSelector = this.tools?.fileSelector;
    const menuCheck = this.tools?.menuCheck;

    if (fileSelector == null) {
      return;
    }

    if (menuCheck == null) {
      throw new Error(`${this.label} file field has no tools menu.`);
    }

    const fileFieldCount = await page.count(fileSelector);
    const hasFileField = fileFieldCount > 0;

    if (hasFileField) {
      return;
    }

    await setMenuOpen(page, { menuCheck, siteLabel: this.label }, true);

    const deadline = Date.now() + TOOL_SHOWN_WAIT_MILLISECONDS;

    while (Date.now() < deadline) {
      const laterCount = await page.count(fileSelector);
      const isFileFieldShown = laterCount > 0;

      if (isFileFieldShown) {
        return;
      }

      await setTimeout(TOOL_SHOWN_PAUSE_MILLISECONDS);
    }
  }

  async finishFileField(page: ChromeTab): Promise<void> {
    const fileSelector = this.tools?.fileSelector;
    const menuCheck = this.tools?.menuCheck;

    if (fileSelector == null) {
      return;
    }

    if (menuCheck == null) {
      throw new Error(`${this.label} file field has no tools menu.`);
    }

    await setMenuOpen(page, { menuCheck, siteLabel: this.label }, false);

    const stillOpen = await page.evaluate(menuCheck.isOpen);

    if (stillOpen == false) {
      return;
    }

    await page.evaluate(menuCheck.pressEscape);
  }

  private findAddressMarker(conversationId: string): string {
    for (const marker of this.address.conversationMarkers) {
      if (conversationId.includes(marker)) {
        return marker;
      }
    }

    const defaultMarker = this.address.conversationMarkers[0];

    if (defaultMarker == null) {
      throw new Error(`${this.label} has no conversation marker.`);
    }

    return defaultMarker;
  }

  private isConversationAlreadyOpen(page: ChromeTab): boolean {
    const stayOnMarker = this.address.stayWhenAddressIncludesMarker == true;

    if (stayOnMarker) {
      const marker = this.address.conversationMarkers[0] ?? "";

      return page.url().includes(marker);
    }

    return this.parseConversationId(page.url()) != null;
  }

  private isSignedOutAddress(page: ChromeTab): boolean {
    const marker = this.signIn.signedOutUrlMarker;

    if (marker == null) {
      return false;
    }

    return page.url().includes(marker);
  }

  private async countSignedOut(page: ChromeTab): Promise<number> {
    const selector = this.signIn.signedOutSelector;

    if (selector == null) {
      return 0;
    }

    return await page.count(selector);
  }
}
