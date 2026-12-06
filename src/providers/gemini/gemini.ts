// The signed-in Gemini chat. The page functions stay here because
// Playwright sends them into the page, where they cannot see this file.

import { BrowserChat } from "@/providers/browser-chat.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";

export const gemini = new BrowserChat({
  homeUrl: "https://gemini.google.com/",
  address: {
    origin: "https://gemini.google.com",
    newChatUrl: "https://gemini.google.com/app",
    conversationMarkers: ["/app/"],
    sidebarSelector: 'a[href*="/app/"]',
  },
  composer: {
    fillSelectors: [
      '[aria-label="Enter a prompt for Gemini"]',
      "div.ql-editor",
    ],
    sendSelectors: [
      'button[aria-label="Send message"]',
      'button[aria-label*="Send" i]',
    ],
  },
  signIn: {
    readySelector: '[aria-label="Enter a prompt for Gemini"]',
    signedOutSelector: 'button:has-text("Sign in")',
  },
  reading: {
    replies: function getGeminiReplies(): string[] {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      const replies: string[] = [];
      const userSelector =
        "user-query, .query-text, .user-query, [data-message-author='user']";
      const assistantSelector =
        "model-response, message-content, .model-response-text, .response-content";
      const answerNodes = document.querySelectorAll(assistantSelector);
      var reply = "";
      var wasPreviousSpace = false;
      var ancestor: Element | null = null;
      var heading = "gemini said";

      for (const answerNode of answerNodes) {
        ancestor = answerNode.parentElement;

        if (ancestor != null && ancestor.closest(assistantSelector) != null) {
          continue;
        }

        if (answerNode.closest(userSelector) != null) continue;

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

        // The page joins its speaker label to the answer. "Gemini saidready" becomes "ready".
        const isHeadingPrefix =
          reply.slice(0, heading.length).toLowerCase() == heading;

        if (isHeadingPrefix) {
          reply = reply.slice(heading.length);

          if (reply.charAt(0) == " ") reply = reply.slice(1);
        }

        const isReplyBlank = reply.length == 0;

        if (isReplyBlank) continue;

        // Search paints this status, then replaces it with the answer.
        if (reply.toLowerCase() == "searching the web") continue;

        replies.push(reply);
      }

      return replies;
    },
    turns: function getGeminiTurns(): PageTurn[] {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      const turns: PageTurn[] = [];
      const userSelector =
        "user-query, .query-text, .user-query, [data-message-author='user']";
      const assistantSelector =
        "model-response, message-content, .model-response-text, .response-content";
      const turnNodes = document.querySelectorAll(
        `${userSelector}, ${assistantSelector}`,
      );
      var speaker = "";
      var ancestor: Element | null = null;

      for (const turnNode of turnNodes) {
        const isUser = turnNode.matches(userSelector);

        ancestor = turnNode.parentElement;

        if (isUser == false && turnNode.closest(userSelector) != null) continue;

        if (
          isUser &&
          ancestor != null &&
          ancestor.closest(userSelector) != null
        ) {
          continue;
        }

        if (
          isUser == false &&
          ancestor != null &&
          ancestor.closest(assistantSelector) != null
        ) {
          continue;
        }

        speaker = "Gemini";

        if (isUser) speaker = "You";

        turns.push({ speaker, text: turnNode.textContent ?? "" });
      }

      return turns;
    },
  },
  tools: {
    menuCheck: {
      choices: [
        { askedFlag: "search", label: "Search Google" },
        { askedFlag: "image", label: "Create image" },
      ],
      isOpen: function isGeminiToolsOpen(): boolean {
        // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
        // Keep every helper inline so no nested named function is rewritten during bundling.
        return document.querySelector("[role='menuitemcheckbox']") != null;
      },
      clickMenu: function clickGeminiTools(): boolean {
        // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
        // Keep every helper inline so no nested named function is rewritten during bundling.
        const button = document.querySelector(
          '[aria-label="Upload and tools"]',
        );

        if (button instanceof HTMLElement == false) return false;

        button.click();

        return true;
      },
      getCheck: function getGeminiCheck(toolName: string): string {
        // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
        // Keep every helper inline so no nested named function is rewritten during bundling.
        const menuChoices = document.querySelectorAll(
          "[role='menuitemcheckbox']",
        );
        const expected = toolName.toLowerCase();

        for (const menuChoice of menuChoices) {
          // Collapse a line break in the checkbox label to one space.
          const choiceLabel = (menuChoice.textContent ?? "")
            .replace(/\s+/g, " ")
            .trim();

          if (choiceLabel.toLowerCase() != expected) continue;

          if (menuChoice.getAttribute("aria-checked") == "true") return "on";

          return "off";
        }

        return "missing";
      },
      pressEscape: function pressEscape(): void {
        // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
        // Keep every helper inline so no nested named function is rewritten during bundling.
        document.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            code: "Escape",
            bubbles: true,
          }),
        );
      },
    },
    fileSelector: 'input[type="file"]',
  },
  modelMenu: {
    selectedSelector: 'button[aria-label*="model" i]',
    openSelectors: [
      'button[aria-label*="model" i]',
      'button[aria-label*="Model" i]',
      '[data-test-id="model-selector"]',
      'button:has-text("Gemini")',
      'button:has-text("Flash")',
      'button:has-text("Pro")',
    ],
    getNames: function getGeminiModelNames(): string[] {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      // Gemini's model click builds this from the open menu and the row roles.
      const openMenu = '[role="menu"], [role="listbox"], mat-menu-panel';
      const menuRows = `${openMenu} [role="menuitem"], ${openMenu} [role="option"]`;
      const names: string[] = [];
      const choiceNodes = document.querySelectorAll(menuRows);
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
    clickName: function clickGeminiModel(choiceName: string): boolean {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      // Gemini's model click builds this from the open menu and the row roles.
      const openMenu = '[role="menu"], [role="listbox"], mat-menu-panel';
      const menuRows = `${openMenu} [role="menuitem"], ${openMenu} [role="option"]`;
      const choiceNodes = document.querySelectorAll(menuRows);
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
