// The signed-in Grok chat. The page functions stay here because
// Playwright sends them into the page, where they cannot see this file.

import { BrowserChat } from "@/providers/browser-chat.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";

export const grok = new BrowserChat({
  homeUrl: "https://grok.com/",
  address: {
    origin: "https://grok.com",
    newChatUrl: "https://grok.com/",
    conversationMarkers: ["/c/"],
    sidebarSelector: 'a[href*="/c/"]',
  },
  composer: {
    fillSelectors: [
      '[aria-label="Message Grok"]',
      '[aria-label="Ask Grok anything"]',
      "div.tiptap.ProseMirror",
    ],
    sendSelectors: ['button[aria-label="Send"]'],
    stopSelectors: ['button[aria-label*="Stop"]'],
  },
  signIn: {
    readySelector: '[aria-label="Message Grok"]',
    signedOutSelector: 'a[href*="/sign-in"], button:has-text("Sign in")',
    waitMilliseconds: 4_000,
  },
  reading: {
    replies: function getGrokReplies(): string[] {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      const replies: string[] = [];
      const messageNodes = document.querySelectorAll(
        '[data-testid="assistant-message"]',
      );
      var reply = "";
      var wasPreviousSpace = false;
      var spacedReply = "";
      var messageChildTestId = "";
      var replyLabel = "";

      for (const messageNode of messageNodes) {
        const footer = messageNode.nextElementSibling;

        // The action row arrives when the answer is finished, not while Grok is thinking.
        if (footer == null) continue;
        if (footer.getAttribute("data-testid") != "response-footer-actions") {
          continue;
        }

        spacedReply = "";

        // The heading is the speaker name, glued to the answer with no space.
        for (const messageChild of messageNode.children) {
          messageChildTestId = messageChild.getAttribute("data-testid") ?? "";

          if (messageChild.tagName == "H2") continue;
          if (messageChildTestId == "conversation-trace-slot") continue;
          if (messageChildTestId == "response-footer-actions") continue;

          const hasReplyWords = spacedReply.length > 0;

          if (hasReplyWords) spacedReply += "\n";

          spacedReply += messageChild.textContent ?? "";
        }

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

        // These labels sit in the answer slot before the words arrive.
        replyLabel = reply.toLowerCase();

        while (replyLabel.endsWith(".") || replyLabel.endsWith("…")) {
          replyLabel = replyLabel.slice(0, -1);
        }

        if (replyLabel == "reconnecting") continue;
        if (replyLabel == "thinking") continue;

        replies.push(reply);
      }

      return replies;
    },
    turns: function getGrokTurns(): PageTurn[] {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      const turns: PageTurn[] = [];
      const messageNodes = document.querySelectorAll(
        '[data-testid="user-message"], [data-testid="assistant-message"]',
      );
      var speaker = "";
      var turnWords = "";
      var messageChildTestId = "";

      for (const messageNode of messageNodes) {
        const isUser =
          messageNode.getAttribute("data-testid") == "user-message";
        const footer = messageNode.nextElementSibling;

        if (isUser == false) {
          if (footer == null) continue;

          if (footer.getAttribute("data-testid") != "response-footer-actions") {
            continue;
          }
        }

        turnWords = "";

        // Skip the speaker heading and the action row. Those are not the turn.
        for (const messageChild of messageNode.children) {
          messageChildTestId = messageChild.getAttribute("data-testid") ?? "";

          if (messageChild.tagName == "H2") continue;
          if (messageChildTestId == "conversation-trace-slot") continue;
          if (messageChildTestId == "user-message-actions") continue;
          if (messageChildTestId == "response-footer-actions") continue;

          const hasTurnWords = turnWords.length > 0;

          if (hasTurnWords) turnWords += "\n";

          turnWords += messageChild.textContent ?? "";
        }

        speaker = "Grok";

        if (messageNode.getAttribute("data-testid") == "user-message") {
          speaker = "You";
        }

        turns.push({ speaker, text: turnWords });
      }

      return turns;
    },
  },
  tools: {
    imagePoll: {
      clickLabel: "Create an image",
      confirmLabel: "Image options",
      isShown: function getImageChoice(): string {
        // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
        // Keep every helper inline so no nested named function is rewritten during bundling.
        const buttons = document.querySelectorAll("button");

        for (const button of buttons) {
          if (button.getAttribute("aria-label") == "Image options")
            return "shown";
        }

        return "missing";
      },
      clickWaitMilliseconds: 4_000,
      clickPauseMilliseconds: 250,
    },
  },
  modelMenu: {
    selectedSelector: 'button[aria-label="Model select"]',
    openSelectors: ['button[aria-label="Model select"]'],
    getNames: function getGrokModelNames(): string[] {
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
    clickName: function clickGrokModel(choiceName: string): boolean {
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
