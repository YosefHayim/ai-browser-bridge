// The signed-in Perplexity chat. The page functions stay here because
// Playwright sends them into the page, where they cannot see this file.

import { BrowserChat } from "@/providers/browser-chat.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";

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
      var reply = "";
      var wasPreviousSpace = false;
      var ancestor: Element | null = null;

      for (const answerNode of answerNodes) {
        ancestor = answerNode.parentElement;

        if (answerNode.closest("h1") != null) continue;
        if (answerNode.closest('[class*="user-bubble"]') != null) continue;

        if (ancestor != null && ancestor.closest(".prose") != null) continue;

        const spacedReply = answerNode.textContent ?? "";

        reply = "";
        wasPreviousSpace = false;

        for (const character of spacedReply) {
          const isSpace = " \n\r\t\f\v\u00a0".includes(character);

          if (isSpace) {
            wasPreviousSpace = reply.length > 0;
            continue;
          }

          if (wasPreviousSpace) reply += " ";

          wasPreviousSpace = false;
          reply += character;
        }

        const isReplyBlank = reply.length == 0;

        if (isReplyBlank) continue;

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
      var speaker = "";
      var ancestor: Element | null = null;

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

        if (isUser) speaker = "You";

        turns.push({ speaker, text: turnNode.textContent ?? "" });
      }

      return turns;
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
            if (button.getAttribute("aria-label") != label) continue;

            const pressed = button.getAttribute("aria-pressed");

            if (pressed == null) continue;

            if (pressed == "true") return "on";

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

        if (pageCopy.includes("per month") == false) return "closed";
        if (pageCopy.includes("perplexity max")) return "open";
        if (pageCopy.includes("billed yearly")) return "open";

        return "closed";
      },
      getChip: function getResearchChip(): string {
        // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
        // Keep every helper inline so no nested named function is rewritten during bundling.
        const chipNodes = document.querySelectorAll("button, div, span");

        for (const chipNode of chipNodes) {
          if (chipNode.closest("[role='menu']") != null) continue;
          if (chipNode.closest("[role='dialog']") != null) continue;
          if (chipNode.closest("[role='alertdialog']") != null) continue;

          // Collapse a line break in the chip label to one space.
          const chipLabel = (chipNode.textContent ?? "")
            .replace(/\s+/g, " ")
            .trim();
          const isChipLabelOutOfRange =
            chipLabel.length == 0 || chipLabel.length > 40;

          if (isChipLabelOutOfRange) continue;
          if (chipLabel.toLowerCase().includes("deep research") == false)
            continue;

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
    getNames: function getPerplexityModelNames(): string[] {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      const names: string[] = [];
      const choiceNodes = document.querySelectorAll(
        '[role="menuitem"], [role="menuitemradio"]',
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
    clickName: function clickPerplexityModel(choiceName: string): boolean {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      const choiceNodes = document.querySelectorAll(
        '[role="menuitem"], [role="menuitemradio"]',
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
  },
});
