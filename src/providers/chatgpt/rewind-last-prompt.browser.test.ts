// Runs rewind in a headless Chrome of its own, on a page built like a ChatGPT
// chat: the last message, its answer, and the normal message box with a draft.
// The tests skip when Chrome is not installed.

import { existsSync } from "node:fs";
import { type Browser, chromium, type Page } from "playwright-core";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";
import { listChromeExecutablePaths } from "@/browser/chrome-doctor.ts";
import { PlaywrightTab } from "@/browser/playwright-tab.ts";
import { rewindLastPrompt } from "./rewind-last-prompt.ts";

const chromePath = listChromeExecutablePaths(
  process.platform,
  process.env,
).find(function isInstalled(candidate) {
  return existsSync(candidate);
});
const hasChrome = chromePath != null;

const promptWithListAndCode = `Sort these:

- wolf
- fox

  if (isFox) {
    run();
  }`;

const textareaEditBox = "<textarea></textarea>";
const richEditBox =
  '<div contenteditable="true" role="textbox" style="white-space: pre-wrap"></div>';

interface ChatPage {
  editBoxHtml: string;
  // Null when the edit box never opens.
  editBoxDelayMilliseconds: number | null;
  // The attribute that says this part of the turn is the answer.
  answerMark: string;
  answerHtml: string;
}

const answerMarks = [
  'data-content-search-unit-key="2:1:assistant"',
  'data-message-author-role="assistant"',
  'data-conversation-role="assistant"',
];

const quickChatPage: ChatPage = {
  editBoxHtml: textareaEditBox,
  editBoxDelayMilliseconds: 0,
  answerMark: 'data-content-search-unit-key="2:1:assistant"',
  answerHtml: "Sorted.",
};

describe.skipIf(hasChrome == false)("rewindLastPrompt in Chrome", () => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    if (chromePath == null) {
      throw new Error("Chrome is not installed.");
    }

    browser = await chromium.launch({ executablePath: chromePath });
  }, 60_000);

  beforeEach(async () => {
    page = await browser.newPage();
  });

  afterEach(async () => {
    await page.close();
  });

  afterAll(async () => {
    await browser.close();
  }, 60_000);

  // Edit replaces the message with an edit box that holds its words. Each Send
  // button notes which box it sent and the exact words.
  async function openChat(chatPage: ChatPage): Promise<void> {
    await page.setContent(`
      <div data-turn-key="1">
        <div data-content-search-unit-key="1:0:user">
          <div data-markdown-text-tone="user-message">An older message</div>
        </div>
      </div>
      <div data-turn-key="2">
        <div id="message">
          <div data-content-search-unit-key="2:0:user">
            <div data-markdown-text-tone="user-message" style="white-space: pre-wrap"></div>
          </div>
          <button aria-label="Edit message">Edit</button>
        </div>
        <div ${chatPage.answerMark}>${chatPage.answerHtml}</div>
      </div>
      <textarea id="message-box">An unsent draft</textarea>
      <button id="message-box-send" data-testid="send-button">Send</button>
      <ul id="sent"></ul>`);

    await page.evaluate(
      function connectButtons({ originalPrompt, editBoxHtml, delay }) {
        const message = document.querySelector("#message");
        const messageWords = message?.querySelector(
          '[data-markdown-text-tone="user-message"]',
        );
        const messageBox =
          document.querySelector<HTMLTextAreaElement>("#message-box");
        const sentList = document.querySelector("#sent");

        if (messageWords != null) {
          messageWords.textContent = originalPrompt;
        }

        document
          .querySelector("#message-box-send")
          ?.addEventListener("click", () => {
            const sent = document.createElement("li");

            sent.textContent = `new message: ${messageBox?.value}`;
            sentList?.append(sent);
          });

        message?.querySelector("button")?.addEventListener("click", () => {
          if (delay == null) {
            return;
          }

          setTimeout(() => {
            message.innerHTML = `${editBoxHtml}<button disabled>Send</button>`;

            // Send stays off for a moment, so a click that is too early is lost.
            setTimeout(() => {
              message.querySelector("button")?.removeAttribute("disabled");
            }, 500);

            const editBox = message.querySelector<HTMLElement>(
              "textarea, [contenteditable]",
            );

            if (editBox instanceof HTMLTextAreaElement) {
              editBox.value = originalPrompt;
            } else if (editBox != null) {
              editBox.textContent = originalPrompt;
            }

            message.querySelector("button")?.addEventListener("click", () => {
              const sent = document.createElement("li");
              // biome-ignore lint/performance/useDomNodeTextContent: the rendered text keeps the line breaks
              let editedWords = editBox?.innerText;

              if (editBox instanceof HTMLTextAreaElement) {
                editedWords = editBox.value;
              }

              sent.textContent = `edited message: ${editedWords}`;
              sentList?.append(sent);
            });
          }, delay);
        });
      },
      {
        originalPrompt: promptWithListAndCode,
        editBoxHtml: chatPage.editBoxHtml,
        delay: chatPage.editBoxDelayMilliseconds,
      },
    );
  }

  async function listSentMessages(): Promise<string[]> {
    return await page.locator("#sent li").allTextContents();
  }

  test("sends nothing when the edit box does not open", async () => {
    await openChat({ ...quickChatPage, editBoxDelayMilliseconds: null });

    await expect(
      rewindLastPrompt(new PlaywrightTab(page), "Draw a wolf"),
    ).rejects.toThrow("The edit box did not open. Nothing was sent.");

    expect(await listSentMessages()).toEqual([]);
    expect(await page.locator("#message-box").inputValue()).toBe(
      "An unsent draft",
    );
  }, 20_000);

  test("waits for an edit box that opens late", async () => {
    await openChat({ ...quickChatPage, editBoxDelayMilliseconds: 1_000 });

    await rewindLastPrompt(new PlaywrightTab(page), "Draw a wolf");

    expect(await listSentMessages()).toEqual(["edited message: Draw a wolf"]);
  }, 20_000);

  test("never writes in a text box that is part of the answer", async () => {
    await openChat({
      ...quickChatPage,
      editBoxDelayMilliseconds: null,
      answerHtml:
        '<div id="email" contenteditable="true">Dear Dana</div><button>Send</button>',
    });

    await expect(
      rewindLastPrompt(new PlaywrightTab(page), "Draw a wolf"),
    ).rejects.toThrow("The edit box did not open. Nothing was sent.");

    expect(await page.locator("#email").textContent()).toBe("Dear Dana");
  }, 20_000);

  test.each(answerMarks)(
    "never clicks a Send button outside the edited message, answer marked %s",
    async (answerMark) => {
      await openChat({
        ...quickChatPage,
        answerMark,
        answerHtml: "<button onclick=\"this.id = 'clicked'\">Send</button>",
      });
      await page.addStyleTag({
        content: "#message textarea ~ button { display: none; }",
      });

      await expect(
        rewindLastPrompt(new PlaywrightTab(page), "Draw a wolf"),
      ).rejects.toThrow("Could not find submit button for edited prompt.");

      expect(await listSentMessages()).toEqual([]);
      expect(await page.locator("#clicked").count()).toBe(0);
    },
    20_000,
  );

  test.each(answerMarks)(
    "uses the hidden Edit of the message, not a visible one in the answer marked %s",
    async (answerMark) => {
      await openChat({
        ...quickChatPage,
        answerMark,
        answerHtml:
          '<button aria-label="Edit image" onclick="this.id = \'clicked\'">Edit</button>',
      });
      await page.addStyleTag({
        content: '[aria-label="Edit message"] { display: none; }',
      });

      await rewindLastPrompt(new PlaywrightTab(page), "Draw a wolf");

      expect(await listSentMessages()).toEqual(["edited message: Draw a wolf"]);
      expect(await page.locator("#clicked").count()).toBe(0);
    },
    20_000,
  );

  test("sends nothing in a chat without a message of yours", async () => {
    await page.setContent("<textarea>An unsent draft</textarea>");

    await expect(
      rewindLastPrompt(new PlaywrightTab(page), "Draw a wolf"),
    ).rejects.toThrow("No user message found to rewind.");

    expect(await page.locator("textarea").inputValue()).toBe("An unsent draft");
  }, 20_000);

  test.each([
    { boxKind: "plain", editBoxHtml: textareaEditBox },
    { boxKind: "rich", editBoxHtml: richEditBox },
  ])(
    "resends a prompt with a list and code unchanged from a $boxKind edit box",
    async ({ editBoxHtml }) => {
      await openChat({ ...quickChatPage, editBoxHtml });

      await rewindLastPrompt(new PlaywrightTab(page));

      expect(await listSentMessages()).toEqual([
        `edited message: ${promptWithListAndCode}`,
      ]);
    },
    20_000,
  );

  test.each([
    { boxKind: "plain", editBoxHtml: textareaEditBox },
    { boxKind: "rich", editBoxHtml: richEditBox },
  ])(
    "keeps the line breaks of new words in a $boxKind edit box",
    async ({ editBoxHtml }) => {
      await openChat({ ...quickChatPage, editBoxHtml });

      await rewindLastPrompt(
        new PlaywrightTab(page),
        "Draw:\n- a wolf\n- a fox",
      );

      expect(await listSentMessages()).toEqual([
        "edited message: Draw:\n- a wolf\n- a fox",
      ]);
    },
    20_000,
  );
});
