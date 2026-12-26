// What a chat site fills in to describe itself to BrowserChat.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import type { ListedChoiceMenu } from "@/providers/shared/choice-menu.ts";
import type { EffortMenu } from "@/providers/shared/choose-effort.ts";
import type { SidebarLink } from "@/providers/shared/sidebar-links.ts";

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

export interface BrowserChatSignIn {
  readySelector: string;
  signedOutSelector?: string;
  signedOutUrlMarker?: string;
  waitMilliseconds?: number;
}

export interface BrowserChatReading {
  replies: () => string[];
  turns: () => PageTurn[];
  // The site's own message when it will not answer, or null.
  failure?: () => string | null;
}

type BrowserChatToolFlag = "search" | "image" | "research";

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
