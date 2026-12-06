// The signed-in Claude chat. The page functions stay here because
// Playwright sends them into the page, where they cannot see this file.

import { BrowserChat } from "@/providers/browser-chat.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";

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
  },
  reading: {
    replies: function getClaudeReplies(): string[] {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      const replies: string[] = [];
      const answerNodes = document.querySelectorAll(".standard-markdown");
      var reply = "";
      var wasPreviousSpace = false;

      for (const answerNode of answerNodes) {
        const insideUser = answerNode.closest('[data-testid="user-message"]');

        if (insideUser != null) continue;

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
    turns: function getClaudeTurns(): PageTurn[] {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      const turns: PageTurn[] = [];
      const turnNodes = document.querySelectorAll(
        '[data-testid="user-message"], .standard-markdown',
      );
      var speaker = "";

      for (const turnNode of turnNodes) {
        const isUser = turnNode.getAttribute("data-testid") == "user-message";
        const insideUser = turnNode.closest('[data-testid="user-message"]');

        if (isUser == false && insideUser != null) continue;

        speaker = "Claude";

        if (isUser) speaker = "You";

        turns.push({ speaker, text: turnNode.textContent ?? "" });
      }

      return turns;
    },
  },
  modelMenu: {
    selectedSelector: '[data-testid="model-selector-dropdown"]',
    openSelectors: ['[data-testid="model-selector-dropdown"]'],
    getNames: function getClaudeModelNames(): string[] {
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
    clickName: function clickClaudeModel(choiceName: string): boolean {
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
