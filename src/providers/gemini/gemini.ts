// The signed-in Gemini chat. The page functions stay here because
// Playwright sends them into the page, where they cannot see this file.

import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { BrowserChat } from "@/providers/shared-page/browser-chat.ts";
import type { ListedModelClick } from "@/providers/shared-page/choice-menu.ts";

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
    stopSelectors: ['button[aria-label="Stop response"]'],
  },
  signIn: {
    readySelector: '[aria-label="Enter a prompt for Gemini"]',
    signedOutSelector: 'button:has-text("Sign in")',
    waitMilliseconds: 4_000,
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
      let reply = "";
      let ancestor: Element | null = null;
      const heading = "gemini said";

      for (const answerNode of answerNodes) {
        ancestor = answerNode.parentElement;

        if (ancestor != null && ancestor.closest(assistantSelector) != null) {
          continue;
        }

        if (answerNode.closest(userSelector) != null) {
          continue;
        }

        // The action row (Copy, Good response) arrives when the answer is finished.
        const responseNode = answerNode.closest("model-response");

        if (responseNode == null) {
          continue;
        }

        const hasActionRow =
          responseNode.querySelector("message-actions") != null;

        if (hasActionRow == false) {
          continue;
        }

        reply = window.bridgeReadAnswerWords(answerNode);

        // The page puts its speaker label before the answer. "Gemini said\nready" becomes "ready".
        const isHeadingPrefix =
          reply.slice(0, heading.length).toLowerCase() == heading;

        if (isHeadingPrefix) {
          reply = reply.slice(heading.length).trim();
        }

        const isReplyBlank = reply.length == 0;

        if (isReplyBlank) {
          continue;
        }

        // Search paints this status, then replaces it with the answer.
        if (reply.toLowerCase() == "searching the web") {
          continue;
        }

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
      let speaker = "";
      let turnWords = "";
      let ancestor: Element | null = null;
      const heading = "gemini said";

      for (const turnNode of turnNodes) {
        const isUser = turnNode.matches(userSelector);

        ancestor = turnNode.parentElement;

        if (isUser == false && turnNode.closest(userSelector) != null) {
          continue;
        }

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

        if (isUser) {
          speaker = "You";
        }

        turnWords = window.bridgeReadAnswerWords(turnNode);

        // The page puts its speaker label before the answer.
        const isHeadingPrefix =
          isUser == false &&
          turnWords.slice(0, heading.length).toLowerCase() == heading;

        if (isHeadingPrefix) {
          turnWords = turnWords.slice(heading.length).trim();
        }

        turns.push({ speaker, text: turnWords });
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

        if (button instanceof HTMLElement == false) {
          return false;
        }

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
          let choiceLabel = "";
          let wasPreviousSpace = false;

          for (const character of menuChoice.textContent ?? "") {
            const isSpace = character.trim().length == 0;

            if (isSpace) {
              wasPreviousSpace = true;
              continue;
            }

            if (wasPreviousSpace && choiceLabel.length > 0) {
              choiceLabel += " ";
            }

            wasPreviousSpace = false;
            choiceLabel += character;
          }

          if (choiceLabel.toLowerCase() != expected) {
            continue;
          }

          if (menuChoice.getAttribute("aria-checked") == "true") {
            return "on";
          }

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
  // The mode picker is the model menu. The page has other menus, such as
  // Upload files, so the choices are read only inside the mode menu.
  modelMenu: {
    selectedSelector: 'button[aria-label^="Open mode picker"]',
    openSelectors: ['button[aria-label^="Open mode picker"]'],
    choiceSelector: '[data-test-id="gem-mode-menu"] [role="menuitemradio"]',
    getNames: getGeminiModeNames,
    clickName: clickGeminiMode,
  },
});

// Each mode shows its name, then a short line under it, as "Auto" and
// "Adapts to your needs". A mode this account cannot use shows a lock and
// opens an upgrade offer, so its name says "(locked)".
function getGeminiModeNames(choiceSelector: string): string[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const names: string[] = [];
  const modeNodes = document.querySelectorAll(choiceSelector);
  let modeName = "";

  for (const modeNode of modeNodes) {
    const nameNode = modeNode.querySelector("gem-menu-item-content span");

    if (nameNode == null) {
      continue;
    }

    modeName = (nameNode.textContent ?? "").trim();

    const isModeNameBlank = modeName.length == 0;

    if (isModeNameBlank) {
      continue;
    }

    const isLocked =
      modeNode.querySelector('mat-icon[fonticon="lock"]') != null;

    if (isLocked) {
      modeName += " (locked)";
    }

    names.push(modeName);
  }

  return names;
}

function clickGeminiMode(listedClick: ListedModelClick): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const modeNodes = document.querySelectorAll(listedClick.choiceSelector);
  let modeName = "";

  for (const modeNode of modeNodes) {
    const nameNode = modeNode.querySelector("gem-menu-item-content span");

    if (nameNode == null) {
      continue;
    }

    modeName = (nameNode.textContent ?? "").trim();

    // A locked mode is listed as "<name> (locked)", so its bare name never
    // matches here. chooseListedModel refuses it before any click.
    if (modeName != listedClick.choiceName) {
      continue;
    }

    if (modeNode instanceof HTMLElement == false) {
      continue;
    }

    modeNode.click();

    return true;
  }

  return false;
}
