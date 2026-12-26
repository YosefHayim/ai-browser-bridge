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
} from "@/providers/shared-page/answer-words-reader.ts";
import {
  chooseEffortLevel,
  type EffortMenu,
} from "@/providers/shared-page/choose-effort.ts";
import {
  openChatAddress,
  pickPathSegment,
} from "@/providers/shared-page/conversation-url.ts";
import { collapsePageWords } from "@/providers/shared-page/page-text.ts";
import { rankConversations } from "@/providers/shared-page/rank-conversation-titles.ts";
import {
  getSettledReplies,
  waitForSettledReply,
} from "@/providers/shared-page/settled-replies.ts";
import {
  type ChatSite,
  pickSiteId,
  pickSiteLabel,
  type SidebarConversation,
  type SiteId,
} from "@/providers/sites/chat-site.ts";

// The composer shows a chosen tool within this wait. Grok's first click waits longer.
const TOOL_SHOWN_WAIT_MILLISECONDS = 2_000;
const TOOL_SHOWN_PAUSE_MILLISECONDS = 200;

export interface BrowserChatAddress {
  origin: string;
  newChatUrl: string;
  conversationMarkers: readonly string[];
  sidebarSelector: string;
  stayWhenAddressIncludesMarker?: boolean;
}

export interface BrowserChatComposer {
  fillSelectors?: readonly string[];
  sendSelectors?: readonly string[];
  stopSelectors: readonly string[];
  sendPrompt?: (page: ChromeTab, prompt: string) => Promise<void>;
}

export interface ListedModelClick {
  choiceSelector: string;
  choiceName: string;
}

export interface ListedChoiceMenu {
  openSelectors: readonly string[];
  selectedSelector?: string;
  choiceSelector: string;
  getNames: (choiceSelector: string) => string[];
  clickName: (listedClick: ListedModelClick) => boolean;
}

export interface BrowserChatSignIn {
  readySelector: string;
  signedOutSelector?: string;
  signedOutUrlMarker?: string;
  waitMilliseconds?: number;
}

export interface BrowserChatReading {
  replies: () => string[];
  turns: () => PageTurn[];
}

export type BrowserChatToolFlag = "search" | "image" | "research";

export interface BrowserChatToggle {
  askedFlag: BrowserChatToolFlag;
  label: string;
  getStatus: (label: string) => string;
  clickInPage?: (label: string) => boolean;
}

export interface BrowserChatImagePoll {
  clickLabel: string;
  confirmLabel: string;
  isShown: () => string;
  clickWaitMilliseconds: number;
  clickPauseMilliseconds: number;
}

export interface BrowserChatResearchMenu {
  addButtonSelector: string;
  choiceLabel: string;
  getUpgrade: () => string;
  getChip: () => string;
  closeSelector: string;
}

export interface BrowserChatMenuChoice {
  askedFlag: BrowserChatToolFlag;
  label: string;
}

export interface BrowserChatMenuCheck {
  choices: readonly BrowserChatMenuChoice[];
  isOpen: () => boolean;
  clickMenu: () => boolean;
  getCheck: (label: string) => string;
  pressEscape: () => void;
}

export interface BrowserChatTools {
  toggles?: readonly BrowserChatToggle[];
  imagePoll?: BrowserChatImagePoll;
  researchMenu?: BrowserChatResearchMenu;
  menuCheck?: BrowserChatMenuCheck;
  fileSelector?: string;
}

// The site's own conversation search. It finds chats the sidebar has not loaded.
export interface BrowserChatSearch {
  openSelector: string;
  queryInputSelector: string;
  getFoundLinks: () => SidebarLink[];
}

export interface BrowserChatDescription {
  homeUrl: string;
  address: BrowserChatAddress;
  composer: BrowserChatComposer;
  signIn: BrowserChatSignIn;
  reading: BrowserChatReading;
  tools?: BrowserChatTools;
  modelMenu?: ListedChoiceMenu;
  effortMenu?: EffortMenu;
  search?: BrowserChatSearch;
}

export interface SidebarLink {
  href: string;
  title: string;
}

// The site search answers as you type. Its list settles within this wait.
const SEARCH_BOX_WAIT_MILLISECONDS = 3_000;
const SEARCH_FIRST_WAIT_MILLISECONDS = 1_200;
const SEARCH_SETTLE_WAIT_MILLISECONDS = 5_000;
const SEARCH_SETTLE_PAUSE_MILLISECONDS = 400;
// A page that just opened draws its sidebar a moment after it loads.
const SIDEBAR_WAIT_MILLISECONDS = 6_000;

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
    this.id = pickSiteId(this.homeUrl);
    this.label = pickSiteLabel(this.id);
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

      return this.pickConversationsFromLinks(foundLinks);
    }

    const links = await waitForSidebarLinks(page, this.address.sidebarSelector);
    const conversations = this.pickConversationsFromLinks(links);

    return rankConversations(conversations, query);
  }

  private pickConversationsFromLinks(
    links: readonly SidebarLink[],
  ): SidebarConversation[] {
    const conversations: SidebarConversation[] = [];

    for (const link of links) {
      const conversation = this.pickConversationFromLink(link.href, link.title);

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
      const fromUrl = this.pickConversationId(conversationId);

      if (fromUrl != null) {
        const marker = this.pickAddressMarker(conversationId);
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

      const marker = this.pickAddressMarker(conversationId);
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

  pickConversationId(conversationUrl: string): string | undefined {
    for (const marker of this.address.conversationMarkers) {
      const conversationId = pickPathSegment(conversationUrl, marker);

      if (conversationId != null) {
        return conversationId;
      }
    }

    return undefined;
  }

  pickConversationFromLink(
    href: string,
    sidebarTitle: string,
  ): SidebarConversation | undefined {
    const fromUrl = this.pickConversationId(href);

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
  ): Promise<string> {
    return waitForSettledReply(
      page,
      this.reading.replies,
      previousReplies,
      timeoutMs,
      listener,
      this.label,
      undefined,
      this.composer.stopSelectors,
    );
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

    const toggles = tools.toggles ?? [];

    for (const toggle of toggles) {
      const isRequested = asked[toggle.askedFlag] == true;

      if (isRequested == false) {
        continue;
      }

      await this.confirmToggle(page, toggle);
    }

    const imagePoll = tools.imagePoll;
    const isImageRequested = asked.image == true;

    if (imagePoll != null && isImageRequested) {
      await this.pollImageChoice(page, imagePoll);
    }

    const researchMenu = tools.researchMenu;
    const isResearchRequested = asked.research == true;

    if (researchMenu != null && isResearchRequested) {
      await this.chooseResearchMenu(page, researchMenu);
    }

    const menuCheck = tools.menuCheck;

    if (menuCheck == null) {
      return;
    }

    for (const menuChoice of menuCheck.choices) {
      const isRequested = asked[menuChoice.askedFlag] == true;

      if (isRequested == false) {
        continue;
      }

      await this.chooseMenuCheck(page, menuCheck, menuChoice);
    }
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

    await this.setMenuOpen(page, menuCheck, true);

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

    await this.setMenuOpen(page, menuCheck, false);

    const stillOpen = await page.evaluate(menuCheck.isOpen);

    if (stillOpen == false) {
      return;
    }

    await page.evaluate(menuCheck.pressEscape);
  }

  private pickAddressMarker(conversationId: string): string {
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

    return this.pickConversationId(page.url()) != null;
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

  private async confirmToggle(
    page: ChromeTab,
    toggle: BrowserChatToggle,
  ): Promise<void> {
    const toggleStatus = await page.evaluate(toggle.getStatus, toggle.label);

    if (toggleStatus == "on") {
      return;
    }

    const clickInPage = toggle.clickInPage;
    let clicked = false;

    if (clickInPage != null) {
      clicked = await page.evaluate(clickInPage, toggle.label);
    }

    if (clickInPage == null) {
      clicked = await page.clickText(toggle.label);
    }

    if (clicked == false) {
      throw new Error(
        `Could not choose ${toggle.label} on this ${this.label} page.`,
      );
    }

    const laterStatus = await page.evaluate(toggle.getStatus, toggle.label);

    if (laterStatus == "on") {
      return;
    }

    throw new Error(
      `Could not see ${toggle.label} turned on for ${this.label}.`,
    );
  }

  private async pollImageChoice(
    page: ChromeTab,
    imagePoll: BrowserChatImagePoll,
  ): Promise<void> {
    const alreadyShown = await page.evaluate(imagePoll.isShown);

    if (alreadyShown == "shown") {
      return;
    }

    const deadline = Date.now() + imagePoll.clickWaitMilliseconds;
    let clicked = false;

    while (Date.now() < deadline && clicked == false) {
      clicked = await page.clickText(imagePoll.clickLabel);

      if (clicked == false) {
        await setTimeout(imagePoll.clickPauseMilliseconds);
      }
    }

    if (clicked == false) {
      throw new Error(
        `Could not choose ${imagePoll.clickLabel} on this ${this.label} page.`,
      );
    }

    const confirmDeadline = Date.now() + TOOL_SHOWN_WAIT_MILLISECONDS;

    while (Date.now() < confirmDeadline) {
      const imageChoice = await page.evaluate(imagePoll.isShown);

      if (imageChoice == "shown") {
        return;
      }

      await setTimeout(TOOL_SHOWN_PAUSE_MILLISECONDS);
    }

    throw new Error(
      `Could not see ${imagePoll.confirmLabel} on the ${this.label} composer.`,
    );
  }

  private async chooseResearchMenu(
    page: ChromeTab,
    researchMenu: BrowserChatResearchMenu,
  ): Promise<void> {
    const opened = await page.clickFirst([researchMenu.addButtonSelector]);

    if (opened == false) {
      throw new Error(`Could not open the ${this.label} tools menu.`);
    }

    const chosen = await page.clickText(researchMenu.choiceLabel);

    if (chosen == false) {
      throw new Error(
        `Could not choose ${researchMenu.choiceLabel} on this ${this.label} page.`,
      );
    }

    const deadline = Date.now() + TOOL_SHOWN_WAIT_MILLISECONDS;
    let isChipShown = false;

    while (Date.now() < deadline) {
      await this.throwWhenResearchUpgradeIsOpen(page, researchMenu);

      const researchChip = await page.evaluate(researchMenu.getChip);

      if (researchChip == "shown") {
        isChipShown = true;
      }

      await setTimeout(TOOL_SHOWN_PAUSE_MILLISECONDS);
    }

    await this.throwWhenResearchUpgradeIsOpen(page, researchMenu);

    if (isChipShown) {
      return;
    }

    throw new Error(
      `Could not see ${researchMenu.choiceLabel} on the ${this.label} composer.`,
    );
  }

  private async throwWhenResearchUpgradeIsOpen(
    page: ChromeTab,
    researchMenu: BrowserChatResearchMenu,
  ): Promise<void> {
    const upgrade = await page.evaluate(researchMenu.getUpgrade);

    if (upgrade != "open") {
      return;
    }

    await page.clickFirst([researchMenu.closeSelector]);

    throw new Error(
      `${this.label} ${researchMenu.choiceLabel} is not available on this account.`,
    );
  }

  private async chooseMenuCheck(
    page: ChromeTab,
    menuCheck: BrowserChatMenuCheck,
    menuChoice: BrowserChatMenuChoice,
  ): Promise<void> {
    await this.setMenuOpen(page, menuCheck, true);
    await this.waitForMenuCheck(page, menuCheck, menuChoice.label);

    const menuStatus = await page.evaluate(
      menuCheck.getCheck,
      menuChoice.label,
    );

    if (menuStatus != "on") {
      const chosen = await page.clickText(menuChoice.label);

      if (chosen == false) {
        throw new Error(
          `Could not choose ${menuChoice.label} on this ${this.label} page.`,
        );
      }

      await this.setMenuOpen(page, menuCheck, true);
      await this.waitForMenuCheck(page, menuCheck, menuChoice.label);
    }

    const laterStatus = await page.evaluate(
      menuCheck.getCheck,
      menuChoice.label,
    );

    await this.setMenuOpen(page, menuCheck, false);

    if (laterStatus != "on") {
      throw new Error(
        `Could not see ${menuChoice.label} turned on for ${this.label}.`,
      );
    }
  }

  private async waitForMenuCheck(
    page: ChromeTab,
    menuCheck: BrowserChatMenuCheck,
    label: string,
  ): Promise<void> {
    const deadline = Date.now() + TOOL_SHOWN_WAIT_MILLISECONDS;

    while (Date.now() < deadline) {
      const menuStatus = await page.evaluate(menuCheck.getCheck, label);

      if (menuStatus != "missing") {
        return;
      }

      await setTimeout(TOOL_SHOWN_PAUSE_MILLISECONDS);
    }
  }

  private async setMenuOpen(
    page: ChromeTab,
    menuCheck: BrowserChatMenuCheck,
    shouldOpen: boolean,
  ): Promise<void> {
    const isOpen = await page.evaluate(menuCheck.isOpen);

    if (isOpen == shouldOpen) {
      return;
    }

    const clicked = await page.evaluate(menuCheck.clickMenu);

    if (clicked == true) {
      return;
    }

    throw new Error(`Could not open the ${this.label} tools menu.`);
  }
}

const MODEL_LIST_PAUSE_MILLISECONDS = 300;
// A site's getNames adds this to a choice the account cannot use, such as a
// Gemini mode behind an upgrade. Its page functions repeat the words, because
// Playwright runs them in the page, where this file is not loaded.
const LOCKED_CHOICE_SUFFIX = " (locked)";

// Playwright serializes this function into the page, where tsx's __name helper is unavailable.
// Keep every helper inline so no nested named function is rewritten during bundling.
export function getListedModelNames(choiceSelector: string): string[] {
  const names: string[] = [];
  const choiceNodes = document.querySelectorAll(choiceSelector);
  let shownName = "";
  let wasPreviousSpace = false;
  let choiceWords = "";
  let childWords = "";

  for (const choiceNode of choiceNodes) {
    choiceWords = choiceNode.textContent ?? "";
    const nameChildren = choiceNode.children;

    // The description sits in a later child and has no space before it.
    // "GPT-5.6" + "Leaving on December 23" would otherwise become one name.
    if (nameChildren != null && nameChildren.length > 1) {
      const nameChild = nameChildren[0];

      childWords = "";

      if (nameChild != null) {
        childWords = nameChild.textContent ?? "";
      }

      const isChildBlank = childWords.trim().length == 0;

      if (isChildBlank == false) {
        choiceWords = childWords;
      }
    }

    shownName = "";
    wasPreviousSpace = false;

    for (const character of choiceWords) {
      const isSpace = " \n\r\t\f\v\u00a0".includes(character);

      if (isSpace) {
        wasPreviousSpace = shownName.length > 0;
        continue;
      }

      if (wasPreviousSpace) {
        shownName += " ";
      }

      wasPreviousSpace = false;
      shownName += character;
    }

    // "Fable 5.2For your toughest challenges" keeps the name and drops the description.
    // The description starts where a capital and a small letter follow a small letter or digit with no space between.
    // It must be at least 10 characters long.
    for (let index = 1; index <= shownName.length - 10; index += 1) {
      const before = shownName[index - 1] ?? "";
      const capital = shownName[index] ?? "";
      const after = shownName[index + 1] ?? "";
      const isNameEnd =
        (before >= "a" && before <= "z") || (before >= "0" && before <= "9");
      const isDescriptionStart =
        capital >= "A" && capital <= "Z" && after >= "a" && after <= "z";

      if (isNameEnd && isDescriptionStart) {
        shownName = shownName.slice(0, index);
        break;
      }
    }

    const isShownNameBlank = shownName.length == 0;

    if (isShownNameBlank) {
      continue;
    }

    if (names.includes(shownName)) {
      continue;
    }

    names.push(shownName);
  }

  return names;
}

// Playwright serializes this function into the page, where tsx's __name helper is unavailable.
// Keep every helper inline so no nested named function is rewritten during bundling.
export function clickListedModel(listedClick: ListedModelClick): boolean {
  const choiceNodes = document.querySelectorAll(listedClick.choiceSelector);
  let shownName = "";
  let wasPreviousSpace = false;
  let choiceWords = "";
  let childWords = "";

  for (const choiceNode of choiceNodes) {
    choiceWords = choiceNode.textContent ?? "";
    const nameChildren = choiceNode.children;

    // The description sits in a later child and has no space before it.
    if (nameChildren != null && nameChildren.length > 1) {
      const nameChild = nameChildren[0];

      childWords = "";

      if (nameChild != null) {
        childWords = nameChild.textContent ?? "";
      }

      const isChildBlank = childWords.trim().length == 0;

      if (isChildBlank == false) {
        choiceWords = childWords;
      }
    }

    shownName = "";
    wasPreviousSpace = false;

    for (const character of choiceWords) {
      const isSpace = " \n\r\t\f\v\u00a0".includes(character);

      if (isSpace) {
        wasPreviousSpace = shownName.length > 0;
        continue;
      }

      if (wasPreviousSpace) {
        shownName += " ";
      }

      wasPreviousSpace = false;
      shownName += character;
    }

    // "GPT-6 LunaBest for everyday use" keeps the name and drops the description.
    // The description starts where a capital and a small letter follow a small letter or digit with no space between.
    // It must be at least 10 characters long.
    for (let index = 1; index <= shownName.length - 10; index += 1) {
      const before = shownName[index - 1] ?? "";
      const capital = shownName[index] ?? "";
      const after = shownName[index + 1] ?? "";
      const isNameEnd =
        (before >= "a" && before <= "z") || (before >= "0" && before <= "9");
      const isDescriptionStart =
        capital >= "A" && capital <= "Z" && after >= "a" && after <= "z";

      if (isNameEnd && isDescriptionStart) {
        shownName = shownName.slice(0, index);
        break;
      }
    }

    if (shownName != listedClick.choiceName) {
      continue;
    }

    if (choiceNode instanceof HTMLElement == false) {
      continue;
    }

    choiceNode.click();

    return true;
  }

  return false;
}

export async function chooseListedModel(
  page: ChromeTab,
  menu: ListedChoiceMenu,
  label: string,
  choiceName: string,
): Promise<void> {
  const openDeadline = Date.now() + 3_000;
  let opened = false;

  while (Date.now() < openDeadline) {
    opened = await page.clickFirst(menu.openSelectors);

    if (opened) {
      break;
    }

    await setTimeout(MODEL_LIST_PAUSE_MILLISECONDS);
  }

  if (opened == false) {
    throw new Error(`Could not open the ${label} model list.`);
  }

  // The menu paints after the click, and Gemini adds its other rows a moment
  // after the first one. Read until the asked name shows, or the wait ends.
  const readDeadline = Date.now() + 2_000;
  const lockedChoiceName = `${choiceName.trim()}${LOCKED_CHOICE_SUFFIX}`;
  let names = await page.evaluate(menu.getNames, menu.choiceSelector);
  let choices = pickMenuNames(names);
  let chosenName = pickListedMenuName(choices, choiceName);
  let lockedName = pickListedMenuName(choices, lockedChoiceName);

  while (Date.now() < readDeadline) {
    const isAskedNameShown = chosenName != null || lockedName != null;

    if (isAskedNameShown) {
      break;
    }

    await setTimeout(MODEL_LIST_PAUSE_MILLISECONDS);
    names = await page.evaluate(menu.getNames, menu.choiceSelector);
    choices = pickMenuNames(names);
    chosenName = pickListedMenuName(choices, choiceName);
    lockedName = pickListedMenuName(choices, lockedChoiceName);
  }

  const isChoiceListEmpty = choices.length == 0;

  if (isChoiceListEmpty) {
    throw new Error(`Could not read the model list on this ${label} page.`);
  }

  const available = choices.join(", ");
  let isLockedChoice = lockedName != null;

  if (chosenName != null && chosenName.endsWith(LOCKED_CHOICE_SUFFIX)) {
    isLockedChoice = true;
  }

  // Clicking a locked choice opens an upgrade offer instead of switching.
  if (isLockedChoice) {
    await page.clickFirst(menu.openSelectors);

    const lockedChoice = lockedName ?? chosenName ?? choiceName;
    const lockedChoiceTitle = lockedChoice.slice(
      0,
      -LOCKED_CHOICE_SUFFIX.length,
    );

    throw new Error(
      `${lockedChoiceTitle} is locked on this ${label} account. Pick a choice without "(locked)". Available models: ${available}.`,
    );
  }

  if (chosenName == null) {
    await page.clickFirst(menu.openSelectors);

    throw new Error(
      `Could not choose ${choiceName} on this ${label} page. Available models: ${available}.`,
    );
  }

  const clicked = await page.evaluate(menu.clickName, {
    choiceSelector: menu.choiceSelector,
    choiceName: chosenName,
  });

  if (clicked == false) {
    // An open menu would catch the prompt the next step types.
    await page.clickFirst(menu.openSelectors);

    throw new Error(`Could not choose ${chosenName} on this ${label} page.`);
  }

  const selectedSelector = menu.selectedSelector;

  if (selectedSelector == null || selectedSelector.length == 0) {
    return;
  }

  await confirmListedModel(
    page,
    selectedSelector,
    chosenName,
    label,
    menu.choiceSelector,
  );
}

const MODEL_CONFIRM_WAIT_MILLISECONDS = 2_000;
const MODEL_CONFIRM_POLL_MILLISECONDS = 200;

export async function confirmListedModel(
  page: ChromeTab,
  selectedSelector: string,
  chosenName: string,
  label: string,
  choiceSelector?: string,
): Promise<void> {
  const deadline = Date.now() + MODEL_CONFIRM_WAIT_MILLISECONDS;

  while (true) {
    const shown = await page.evaluate(getControlLabel, selectedSelector);
    const showsChosenName = labelShowsChoice(shown, chosenName);

    if (showsChosenName) {
      return;
    }

    if (choiceSelector != null && choiceSelector.length > 0) {
      const checked = await page.evaluate(isCheckedListedChoice, {
        choiceSelector,
        choiceName: chosenName,
      });

      if (checked == true) {
        return;
      }
    }

    if (Date.now() >= deadline) {
      throw new Error(`Could not confirm ${chosenName} on this ${label} page.`);
    }

    await setTimeout(MODEL_CONFIRM_POLL_MILLISECONDS);
  }
}

function labelShowsChoice(shown: unknown, chosenName: string): boolean {
  if (typeof shown != "string") {
    return false;
  }

  const label = collapsePageWords(shown).toLocaleLowerCase();
  const wanted = chosenName.toLocaleLowerCase();
  const isLabelBlank = label.length == 0;

  if (isLabelBlank) {
    return false;
  }

  if (label.includes(wanted)) {
    return true;
  }

  // The button can show a shorter name than the menu, such as "6 Luna".
  const isLabelLongEnough = label.length >= 3;

  if (isLabelLongEnough && wanted.includes(label)) {
    return true;
  }

  return false;
}

export function getControlLabel(selector: string): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const control = document.querySelector(selector);

  if (control == null) {
    return "";
  }

  return control.textContent ?? "";
}

export function isCheckedListedChoice(listedClick: ListedModelClick): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const choiceNodes = document.querySelectorAll(listedClick.choiceSelector);
  let shownName = "";
  let wasPreviousSpace = false;
  let choiceWords = "";
  let childWords = "";

  for (const choiceNode of choiceNodes) {
    choiceWords = choiceNode.textContent ?? "";
    const nameChildren = choiceNode.children;

    if (nameChildren != null && nameChildren.length > 1) {
      const nameChild = nameChildren[0];

      childWords = "";

      if (nameChild != null) {
        childWords = nameChild.textContent ?? "";
      }

      const isChildBlank = childWords.trim().length == 0;

      if (isChildBlank == false) {
        choiceWords = childWords;
      }
    }

    shownName = "";
    wasPreviousSpace = false;

    for (const character of choiceWords) {
      const isSpace = " \n\r\t\f\v\u00a0".includes(character);

      if (isSpace) {
        wasPreviousSpace = shownName.length > 0;
        continue;
      }

      if (wasPreviousSpace) {
        shownName += " ";
      }

      wasPreviousSpace = false;
      shownName += character;
    }

    // "GPT-5.6Leaving on December 23" keeps the name and drops the description.
    // The description starts where a capital and a small letter follow a small letter or digit with no space between.
    // It must be at least 10 characters long.
    for (let index = 1; index <= shownName.length - 10; index += 1) {
      const before = shownName[index - 1] ?? "";
      const capital = shownName[index] ?? "";
      const after = shownName[index + 1] ?? "";
      const isNameEnd =
        (before >= "a" && before <= "z") || (before >= "0" && before <= "9");
      const isDescriptionStart =
        capital >= "A" && capital <= "Z" && after >= "a" && after <= "z";

      if (isNameEnd && isDescriptionStart) {
        shownName = shownName.slice(0, index);
        break;
      }
    }

    if (shownName != listedClick.choiceName) {
      continue;
    }

    const checked = choiceNode.getAttribute("aria-checked");
    const selected = choiceNode.getAttribute("aria-selected");
    const checkedMark = choiceNode.getAttribute("data-state");

    if (checked == "true") {
      return true;
    }

    if (selected == "true") {
      return true;
    }

    if (checkedMark == "checked") {
      return true;
    }
  }

  return false;
}

export function pickListedMenuName(
  choices: readonly string[],
  requested: string,
): string | undefined {
  const wanted = requested.trim().toLocaleLowerCase();

  for (const choice of choices) {
    if (choice.toLocaleLowerCase() == wanted) {
      return choice;
    }
  }

  // "Sonnet" means "Sonnet 5.5" when the page shows no other Sonnet.
  const choicesStartingWithName = choices.filter(
    function isNamedByShortName(choice) {
      return choice.toLocaleLowerCase().startsWith(`${wanted} `);
    },
  );
  const isOneChoiceNamed = choicesStartingWithName.length == 1;

  if (isOneChoiceNamed) {
    return choicesStartingWithName[0];
  }

  return undefined;
}

async function waitForSearchBox(
  page: ChromeTab,
  searchBoxSelector: string,
): Promise<void> {
  // The search box opens a moment after the click.
  const deadline = Date.now() + SEARCH_BOX_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    const searchBoxCount = await page.count(searchBoxSelector);
    const isSearchBoxShown = searchBoxCount > 0;

    if (isSearchBoxShown) {
      return;
    }

    await setTimeout(SEARCH_SETTLE_PAUSE_MILLISECONDS);
  }
}

// Reading the sidebar right after the page opens finds no chats, so wait for the
// first chat link, then until the list stops growing.
async function waitForSidebarLinks(
  page: ChromeTab,
  sidebarSelector: string,
): Promise<SidebarLink[]> {
  const deadline = Date.now() + SIDEBAR_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    const chatLinkCount = await page.count(sidebarSelector);
    const isSidebarDrawn = chatLinkCount > 0;

    if (isSidebarDrawn) {
      break;
    }

    await setTimeout(SEARCH_SETTLE_PAUSE_MILLISECONDS);
  }

  let links = await page.evaluate(getSidebarLinks, sidebarSelector);

  while (Date.now() < deadline) {
    await setTimeout(SEARCH_SETTLE_PAUSE_MILLISECONDS);

    const nextLinks = await page.evaluate(getSidebarLinks, sidebarSelector);
    const isSettled = nextLinks.length == links.length;

    links = nextLinks;

    if (isSettled) {
      break;
    }
  }

  return links;
}

async function waitForSettledLinks(
  page: ChromeTab,
  getFoundLinks: () => SidebarLink[],
): Promise<SidebarLink[]> {
  const deadline = Date.now() + SEARCH_SETTLE_WAIT_MILLISECONDS;
  let foundLinks = await page.evaluate(getFoundLinks);

  while (Date.now() < deadline) {
    await setTimeout(SEARCH_SETTLE_PAUSE_MILLISECONDS);

    const nextLinks = await page.evaluate(getFoundLinks);
    const previousAddresses = foundLinks
      .map(function pickLinkAddress(link) {
        return link.href;
      })
      .join(" ");
    const nextAddresses = nextLinks
      .map(function pickLinkAddress(link) {
        return link.href;
      })
      .join(" ");
    const isSettled = previousAddresses == nextAddresses;

    foundLinks = nextLinks;

    if (isSettled) {
      break;
    }
  }

  return foundLinks;
}

export async function stopOpenReply(
  page: ChromeTab,
  stopSelectors: readonly string[],
  label: string,
): Promise<void> {
  const stopped = await page.clickFirst(stopSelectors);

  if (stopped == false) {
    throw new Error(`Could not stop this ${label} reply.`);
  }
}

// Claude's model menu also holds rows that open other menus.
const NON_MODEL_MENU_ROWS = ["Effort", "More models"];

export function pickMenuNames(names: unknown): string[] {
  if (Array.isArray(names) == false) {
    return [];
  }

  const choices: string[] = [];

  for (const modelName of names) {
    if (typeof modelName != "string") {
      continue;
    }

    const isModelNameBlank = modelName.length == 0;

    if (isModelNameBlank) {
      continue;
    }

    if (NON_MODEL_MENU_ROWS.includes(modelName)) {
      continue;
    }

    choices.push(modelName);
  }

  return choices;
}

export function getSidebarLinks(sidebarSelector: string): SidebarLink[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const links: SidebarLink[] = [];
  const chatLinks = document.querySelectorAll(sidebarSelector);

  for (const chatLink of chatLinks) {
    const href = chatLink.getAttribute("href") ?? "";
    const title = chatLink.textContent ?? "";
    const isHrefBlank = href.length == 0;

    if (isHrefBlank) {
      continue;
    }

    links.push({ href, title });
  }

  return links;
}
