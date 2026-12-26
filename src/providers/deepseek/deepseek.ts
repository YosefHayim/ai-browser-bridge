// The signed-in DeepSeek chat. Sending retries the circle because Enter
// does not send a turn that has a file. The page functions stay here
// because Playwright sends them into the page.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { BrowserChat } from "@/providers/shared-page/browser-chat.ts";

const sendCircle = "div.ds-button--primary.ds-button--circle";

export const deepseek = new BrowserChat({
  homeUrl: "https://chat.deepseek.com/",
  address: {
    origin: "https://chat.deepseek.com",
    newChatUrl: "https://chat.deepseek.com/",
    conversationMarkers: ["/a/chat/s/"],
    sidebarSelector: 'a[href*="/a/chat/s/"]',
  },
  composer: {
    sendPrompt: async function sendDeepSeekPrompt(
      page: ChromeTab,
      prompt: string,
    ): Promise<void> {
      const composerSelectors = [
        'textarea[placeholder="Message DeepSeek"]',
        'textarea[name="search"]',
        "textarea",
      ];
      const didFill = await page.fill(composerSelectors, prompt);
      const isComposerMissing = didFill == false;

      if (isComposerMissing) {
        throw new Error("DeepSeek composer was not found.");
      }

      // DeepSeek enables the circle after the text lands. An early click does not send.
      await setTimeout(300);

      let attempt = 0;

      while (attempt < 3) {
        const didSubmit = await page.clickFirst([sendCircle]);
        const remaining = await page.evaluate(function hasComposerPrompt(
          prompt: string,
        ): boolean {
          // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
          // Keep every helper inline so no nested named function is rewritten during bundling.
          const textarea = document.querySelector("textarea");

          if (textarea instanceof HTMLTextAreaElement == false) {
            return false;
          }

          return textarea.value.includes(prompt);
        }, prompt);

        if (didSubmit && remaining != true) {
          return;
        }

        attempt += 1;

        const canRetrySend = attempt < 3;

        if (canRetrySend) {
          await setTimeout(250);
        }
      }

      await page.pressEnter();
    },
    stopSelectors: ['div[role="button"][aria-label*="Stop"]'],
  },
  signIn: {
    readySelector:
      'textarea[placeholder="Message DeepSeek"], textarea[name="search"]',
    signedOutUrlMarker: "/sign_in",
    waitMilliseconds: 4_000,
  },
  reading: {
    replies: function getDeepSeekReplies(): string[] {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      const replies: string[] = [];
      const answerNodes = document.querySelectorAll(".ds-markdown");
      let reply = "";

      for (const answerNode of answerNodes) {
        if (answerNode.closest(".ds-think-content") != null) {
          continue;
        }

        const parent = answerNode.parentElement;

        if (parent != null && parent.closest(".ds-markdown") != null) {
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
    turns: function getDeepSeekTurns(): PageTurn[] {
      // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
      // Keep every helper inline so no nested named function is rewritten during bundling.
      const turns: PageTurn[] = [];
      const messages = document.querySelectorAll(".ds-message");
      let speaker = "";
      let turnWords = "";
      let answer: Element | null = null;

      for (const message of messages) {
        const parent = message.parentElement;

        if (parent != null && parent.closest(".ds-message") != null) {
          continue;
        }

        answer = null;

        for (const markdownNode of message.querySelectorAll(".ds-markdown")) {
          if (markdownNode.closest(".ds-think-content") != null) {
            continue;
          }

          const markdownParent = markdownNode.parentElement;

          if (
            markdownParent != null &&
            markdownParent.closest(".ds-markdown") != null
          ) {
            continue;
          }

          answer = markdownNode;
          break;
        }

        speaker = "You";
        turnWords = window.bridgeReadAnswerWords(message);

        if (answer != null) {
          speaker = "DeepSeek";
          turnWords = window.bridgeReadAnswerWords(answer);
        }

        turns.push({ speaker, text: turnWords });
      }

      return turns;
    },
  },
  tools: {
    toggles: [
      {
        askedFlag: "search",
        label: "Search",
        getStatus: function getDeepSeekToggle(toggleName: string): string {
          // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
          // Keep every helper inline so no nested named function is rewritten during bundling.
          const toggles = document.querySelectorAll(".ds-toggle-button");

          for (const toggle of toggles) {
            // Collapse a line break in the label to one space.
            let toggleLabel = "";
            let wasPreviousSpace = false;

            for (const character of toggle.textContent ?? "") {
              const isSpace = character.trim().length == 0;

              if (isSpace) {
                wasPreviousSpace = true;
                continue;
              }

              if (wasPreviousSpace && toggleLabel.length > 0) {
                toggleLabel += " ";
              }

              wasPreviousSpace = false;
              toggleLabel += character;
            }

            if (toggleLabel != toggleName) {
              continue;
            }

            const className = toggle.getAttribute("class") ?? "";

            if (className.includes("ds-toggle-button--selected")) {
              return "on";
            }

            return "off";
          }

          return "missing";
        },
        clickInPage: function clickDeepSeekToggle(toggleName: string): boolean {
          // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
          // Keep every helper inline so no nested named function is rewritten during bundling.
          const toggles = document.querySelectorAll(".ds-toggle-button");

          for (const toggle of toggles) {
            // Collapse a line break in the label to one space.
            let toggleLabel = "";
            let wasPreviousSpace = false;

            for (const character of toggle.textContent ?? "") {
              const isSpace = character.trim().length == 0;

              if (isSpace) {
                wasPreviousSpace = true;
                continue;
              }

              if (wasPreviousSpace && toggleLabel.length > 0) {
                toggleLabel += " ";
              }

              wasPreviousSpace = false;
              toggleLabel += character;
            }

            if (toggleLabel != toggleName) {
              continue;
            }

            if (toggle instanceof HTMLElement == false) {
              continue;
            }

            toggle.click();

            return true;
          }

          return false;
        },
      },
      {
        askedFlag: "research",
        label: "DeepThink",
        getStatus: function getDeepSeekToggle(toggleName: string): string {
          // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
          // Keep every helper inline so no nested named function is rewritten during bundling.
          const toggles = document.querySelectorAll(".ds-toggle-button");

          for (const toggle of toggles) {
            // Collapse a line break in the label to one space.
            let toggleLabel = "";
            let wasPreviousSpace = false;

            for (const character of toggle.textContent ?? "") {
              const isSpace = character.trim().length == 0;

              if (isSpace) {
                wasPreviousSpace = true;
                continue;
              }

              if (wasPreviousSpace && toggleLabel.length > 0) {
                toggleLabel += " ";
              }

              wasPreviousSpace = false;
              toggleLabel += character;
            }

            if (toggleLabel != toggleName) {
              continue;
            }

            const className = toggle.getAttribute("class") ?? "";

            if (className.includes("ds-toggle-button--selected")) {
              return "on";
            }

            return "off";
          }

          return "missing";
        },
        clickInPage: function clickDeepSeekToggle(toggleName: string): boolean {
          // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
          // Keep every helper inline so no nested named function is rewritten during bundling.
          const toggles = document.querySelectorAll(".ds-toggle-button");

          for (const toggle of toggles) {
            // Collapse a line break in the label to one space.
            let toggleLabel = "";
            let wasPreviousSpace = false;

            for (const character of toggle.textContent ?? "") {
              const isSpace = character.trim().length == 0;

              if (isSpace) {
                wasPreviousSpace = true;
                continue;
              }

              if (wasPreviousSpace && toggleLabel.length > 0) {
                toggleLabel += " ";
              }

              wasPreviousSpace = false;
              toggleLabel += character;
            }

            if (toggleLabel != toggleName) {
              continue;
            }

            if (toggle instanceof HTMLElement == false) {
              continue;
            }

            toggle.click();

            return true;
          }

          return false;
        },
      },
    ],
  },
});
