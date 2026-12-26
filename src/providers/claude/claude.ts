// The signed-in Claude chat. The page functions stay here because
// Playwright sends them into the page, where they cannot see this file.

import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { BrowserChat } from "@/providers/shared-page/browser-chat.ts";
import {
  clickListedModel,
  getListedModelNames,
} from "@/providers/shared-page/choice-menu.ts";
import type { SidebarLink } from "@/providers/shared-page/sidebar-links.ts";

export const claude = new BrowserChat({
  homeUrl: "https://claude.ai/",
  address: {
    origin: "https://claude.ai",
    newChatUrl: "https://claude.ai/new",
    conversationMarkers: ["/chat/"],
    sidebarSelector: 'nav a[href*="/chat/"]',
    stayWhenAddressIncludesMarker: true,
  },
  composer: {
    fillSelectors: [
      '[data-testid="chat-input"]',
      'div[contenteditable="true"]',
    ],
    sendSelectors: ['button[aria-label="Send message"]'],
    stopSelectors: ['button[aria-label="Stop response"]'],
  },
  signIn: {
    readySelector: '[data-testid="chat-input"]',
    signedOutSelector: 'a[href*="/login"]',
    waitMilliseconds: 4_000,
  },
  reading: {
    replies: function getClaudeReplies(): string[] {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      const replies: string[] = [];
      const answerNodes = document.querySelectorAll(".standard-markdown");

      for (const answerNode of answerNodes) {
        const insideUser = answerNode.closest('[data-testid="user-message"]');

        if (insideUser != null) {
          continue;
        }

        const parent = answerNode.parentElement;

        if (parent != null && parent.closest(".standard-markdown") != null) {
          continue;
        }

        const reply = window.bridgeReadAnswerWords(answerNode);
        const isReplyBlank = reply.length == 0;

        if (isReplyBlank) {
          continue;
        }

        replies.push(reply);
      }

      return replies;
    },
    turns: function getClaudeTurns(): PageTurn[] {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      const turns: PageTurn[] = [];
      const turnNodes = document.querySelectorAll(
        '[data-testid="user-message"], .standard-markdown',
      );
      let speaker = "";

      for (const turnNode of turnNodes) {
        const isUser = turnNode.getAttribute("data-testid") == "user-message";
        const insideUser = turnNode.closest('[data-testid="user-message"]');

        if (isUser == false && insideUser != null) {
          continue;
        }

        speaker = "Claude";

        if (isUser) {
          speaker = "You";
        }

        turns.push({ speaker, text: window.bridgeReadAnswerWords(turnNode) });
      }

      return turns;
    },
  },
  modelMenu: {
    selectedSelector: '[data-testid="model-selector-dropdown"]',
    openSelectors: ['[data-testid="model-selector-dropdown"]'],
    choiceSelector: '[role="menuitem"], [role="menuitemradio"]',
    moreChoicesRow: "More models",
    getNames: getListedModelNames,
    clickName: clickListedModel,
  },
  effortMenu: {
    openSelectors: ['[data-testid="model-selector-dropdown"]'],
    selectedSelector: '[data-testid="model-selector-dropdown"]',
    submenuItemSelector: '[role="menuitem"][aria-haspopup="menu"]',
    submenuName: "Effort",
    levelSelector: "[data-effort-id]",
  },
  search: {
    openSelector: 'nav button[data-action="search"]',
    queryInputSelector: "#command-palette-input",
    getFoundLinks: function getClaudeFoundLinks(): SidebarLink[] {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      // Each found chat is an option whose id ends with the conversation id.
      const foundLinks: SidebarLink[] = [];
      const optionIdPrefix = "command-palette-item-";
      const foundChatNodes = document.querySelectorAll(
        '#command-palette-results [role="option"][data-item-type="conversation"]',
      );

      for (const foundOption of foundChatNodes) {
        const hasConversationId = foundOption.id.startsWith(optionIdPrefix);

        if (hasConversationId == false) {
          continue;
        }

        const conversationId = foundOption.id.slice(optionIdPrefix.length);
        const titleNode = foundOption.querySelector(".truncate");

        foundLinks.push({
          href: `${location.origin}/chat/${conversationId}`,
          title: titleNode?.textContent ?? "",
        });
      }

      return foundLinks;
    },
  },
});
