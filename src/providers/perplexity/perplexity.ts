// The signed-in Perplexity chat. The page functions stay here because
// Playwright sends them into the page, where they cannot see this file.

import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { BrowserChat } from "@/providers/shared/browser-chat.ts";
import {
  clickListedModel,
  getListedModelNames,
} from "@/providers/shared/choice-menu.ts";

export const perplexity = new BrowserChat({
  homeUrl: "https://www.perplexity.ai/",
  address: {
    origin: "https://www.perplexity.ai",
    newChatUrl: "https://www.perplexity.ai/",
    conversationMarkers: ["/session/", "/search/"],
    sidebarSelector: 'a[href*="/session/"], a[href*="/search/"]',
  },
  composer: {
    fillSelectors: ['[aria-label="Ask anything…"]', "#ask-input", "textarea"],
    sendSelectors: ['button[aria-label="Submit"]'],
    stopSelectors: ['button[aria-label*="Stop"]'],
  },
  signIn: {
    readySelector: '[aria-label="Ask anything…"]',
    signedOutSelector: 'button:has-text("Sign in")',
    waitMilliseconds: 4_000,
  },
  reading: {
    replies: function getPerplexityReplies(): string[] {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      const replies: string[] = [];
      const answerNodes = document.querySelectorAll(".prose");
      let reply = "";
      let ancestor: Element | null = null;

      for (const answerNode of answerNodes) {
        ancestor = answerNode.parentElement;

        if (answerNode.closest("h1") != null) {
          continue;
        }

        if (answerNode.closest('[class*="user-bubble"]') != null) {
          continue;
        }

        if (ancestor != null && ancestor.closest(".prose") != null) {
          continue;
        }

        reply = window.bridgeReadAnswerWords(answerNode);

        const isReplyBlank = reply.length == 0;

        if (isReplyBlank) {
          continue;
        }

        replies.push(reply);
      }

      return replies;
    },
    turns: function getPerplexityTurns(): PageTurn[] {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      const turns: PageTurn[] = [];
      const turnNodes = document.querySelectorAll(
        '[class*="user-bubble"], .prose',
      );
      let speaker = "";
      let ancestor: Element | null = null;

      for (const turnNode of turnNodes) {
        const isUser = turnNode.matches('[class*="user-bubble"]');

        ancestor = turnNode.parentElement;

        if (
          isUser &&
          ancestor != null &&
          ancestor.closest('[class*="user-bubble"]') != null
        ) {
          continue;
        }

        if (
          isUser == false &&
          turnNode.closest('[class*="user-bubble"]') != null
        ) {
          continue;
        }

        if (
          isUser == false &&
          ancestor != null &&
          ancestor.closest(".prose") != null
        ) {
          continue;
        }

        speaker = "Perplexity";

        if (isUser) {
          speaker = "You";
        }

        turns.push({ speaker, text: window.bridgeReadAnswerWords(turnNode) });
      }

      return turns;
    },
    // Past the free limit Perplexity sends nothing and shows a notice such as
    // "You've reached your free search limit".
    failure: function getPerplexityLimitNotice(): string | null {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      const notices = document.querySelectorAll<HTMLElement>(
        '[role="dialog"], [role="alert"]',
      );

      for (const notice of notices) {
        // biome-ignore lint/performance/useDomNodeTextContent: the rendered text keeps the line breaks
        const noticeLines = notice.innerText.split("\n");
        const [headline = "", ...explanationLines] = noticeLines;
        const isLimitNotice =
          headline.includes("reached your") && headline.includes("limit");

        if (isLimitNotice == false) {
          continue;
        }

        for (const explanation of explanationLines) {
          if (explanation.trim().length > 0) {
            return `${headline}. ${explanation}`;
          }
        }

        return headline;
      }

      return null;
    },
  },
  tools: {
    toggles: [
      {
        askedFlag: "search",
        label: "Search",
        getStatus: function getPressedButton(label: string): string {
          // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
          // Keep every helper inline so no nested named function is rewritten during bundling.
          const buttons = document.querySelectorAll("button");

          for (const button of buttons) {
            if (button.getAttribute("aria-label") != label) {
              continue;
            }

            const pressed = button.getAttribute("aria-pressed");

            if (pressed == null) {
              continue;
            }

            if (pressed == "true") {
              return "on";
            }

            return "off";
          }

          return "missing";
        },
      },
    ],
    researchMenu: {
      addButtonSelector: '[aria-label="Add files, plugins, and more"]',
      choiceLabel: "Deep Research",
      getUpgrade: function getResearchUpgrade(): string {
        // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
        // Keep every helper inline so no nested named function is rewritten during bundling.
        const pageCopy = (document.body?.textContent ?? "").toLowerCase();

        if (pageCopy.includes("per month") == false) {
          return "closed";
        }

        if (pageCopy.includes("perplexity max")) {
          return "open";
        }

        if (pageCopy.includes("billed yearly")) {
          return "open";
        }

        return "closed";
      },
      getChip: function getResearchChip(): string {
        // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
        // Keep every helper inline so no nested named function is rewritten during bundling.
        const chipNodes = document.querySelectorAll("button, div, span");

        for (const chipNode of chipNodes) {
          if (chipNode.closest("[role='menu']") != null) {
            continue;
          }

          if (chipNode.closest("[role='dialog']") != null) {
            continue;
          }

          if (chipNode.closest("[role='alertdialog']") != null) {
            continue;
          }

          // Collapse a line break in the chip label to one space.
          let chipLabel = "";
          let wasPreviousSpace = false;

          for (const character of chipNode.textContent ?? "") {
            const isSpace = character.trim().length == 0;

            if (isSpace) {
              wasPreviousSpace = true;
              continue;
            }

            if (wasPreviousSpace && chipLabel.length > 0) {
              chipLabel += " ";
            }

            wasPreviousSpace = false;
            chipLabel += character;
          }

          const isChipLabelOutOfRange =
            chipLabel.length == 0 || chipLabel.length > 40;

          if (isChipLabelOutOfRange) {
            continue;
          }

          if (chipLabel.toLowerCase().includes("deep research") == false) {
            continue;
          }

          return "shown";
        }

        return "missing";
      },
      closeSelector: "button[aria-label='Close']",
    },
  },
  modelMenu: {
    selectedSelector: 'button[aria-label="Model"]',
    openSelectors: ['button[aria-label="Model"]'],
    choiceSelector: '[role="menuitem"], [role="menuitemradio"]',
    getNames: getListedModelNames,
    clickName: clickListedModel,
  },
});
