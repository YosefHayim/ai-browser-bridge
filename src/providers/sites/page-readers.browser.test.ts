// Runs each site's own page reader in a headless Chrome, on pages built like
// the site's chat. The tests skip when Chrome is not installed.

import { existsSync } from "node:fs";
import { type Browser, chromium, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { listChromeExecutablePaths } from "@/browser/chrome-doctor.ts";
import { PlaywrightTab } from "@/browser/playwright-tab.ts";
import { askOnOpenPage } from "@/chat/ask-site.ts";
import { getPageThread } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { getFailedReply } from "@/providers/chatgpt/failed-reply.ts";
import { rewindLastPrompt } from "@/providers/chatgpt/rewind-last-prompt.ts";
import {
  listConversations,
  openConversation,
} from "@/providers/duck/duck-conversations.ts";
import { getSiteByName } from "./site-by-name.ts";

const chromePath = listChromeExecutablePaths(
  process.platform,
  process.env,
).find(function isInstalled(candidate) {
  return existsSync(candidate);
});
const hasChrome = chromePath != null;

const chatGptReply =
  '<div data-markdown-text-style="assistant-message">AGREED</div>';
const claudeReply = '<div class="standard-markdown">AGREED</div>';
const geminiReply =
  "<model-response><message-content>AGREED</message-content><message-actions></message-actions></model-response>";
const grokReply =
  '<div data-testid="assistant-message"><h2>Grok</h2><div>AGREED</div></div><div data-testid="response-footer-actions"></div>';
const proseReply = '<div class="prose">AGREED</div>';
const deepSeekReply = '<div class="ds-markdown">AGREED</div>';
const duckReply =
  '<div id="chat-assistant-message-1"><div class="space-y-4">AGREED</div></div>';

const siteReplies = [
  { siteName: "chatgpt", replyHtml: chatGptReply },
  { siteName: "claude", replyHtml: claudeReply },
  { siteName: "gemini", replyHtml: geminiReply },
  { siteName: "grok", replyHtml: grokReply },
  { siteName: "perplexity", replyHtml: proseReply },
  { siteName: "deepseek", replyHtml: deepSeekReply },
  { siteName: "duck", replyHtml: duckReply },
  { siteName: "arena", replyHtml: proseReply },
];

// One reply the page draws as a node inside another node of the same kind.
const nestedReplies = [
  {
    siteName: "chatgpt",
    replyHtml:
      '<div data-content-search-unit-key="1:assistant"><div data-message-author-role="assistant">AGREED</div></div>',
  },
  {
    siteName: "claude",
    replyHtml: `<div class="standard-markdown">${claudeReply}</div>`,
  },
  {
    siteName: "gemini",
    replyHtml:
      '<model-response><div class="response-content"><message-content>AGREED</message-content></div><message-actions></message-actions></model-response>',
  },
  {
    siteName: "perplexity",
    replyHtml: `<div class="prose">${proseReply}</div>`,
  },
  {
    siteName: "deepseek",
    replyHtml: `<div class="ds-markdown">${deepSeekReply}</div>`,
  },
  {
    siteName: "duck",
    replyHtml:
      '<div id="chat-assistant-message-1"><div class="space-y-4"><div class="space-y-4">AGREED</div></div></div>',
  },
  { siteName: "arena", replyHtml: `<div class="prose">${proseReply}</div>` },
];

// A message ChatGPT failed to answer. ChatGPT puts "data-thread-reading-passage"
// on any piece of a message, here on the empty line between two paragraphs.
const chatGptMessagePage = `
  <div data-chatgpt-conversation-selection-target="chat">
    <div data-turn-key="1">
      <div data-content-search-unit-key="1:0:user">
        <div data-user-message-bubble="true">
          <div data-markdown-text-tone="user-message"><p>Sort these</p><span style="display: block; white-space: pre-wrap" data-thread-reading-passage="">\n</span><p>| Part | State |<br>| Names | done |</p></div>
          <button>Show more</button>
        </div>
      </div>
      <button aria-label="Edit message">Edit</button>
      <textarea></textarea>
      <button aria-label="Send">Send</button>
    </div>
    <div role="alert">No response from ChatGPT.<button>Retry</button></div>
  </div>`;

describe.skipIf(hasChrome == false)("page readers", () => {
  let browser: Browser;

  beforeAll(async () => {
    if (chromePath == null) {
      throw new Error("Chrome is not installed.");
    }

    browser = await chromium.launch({ executablePath: chromePath });
  }, 60_000);

  afterAll(async () => {
    await browser.close();
  });

  async function readReplies(
    siteName: string,
    pageHtml: string,
  ): Promise<string[]> {
    const page = await browser.newPage();

    try {
      await page.setContent(`<main>${pageHtml}</main>`);

      return await getSiteByName(siteName).getReplies(new PlaywrightTab(page));
    } finally {
      await page.close();
    }
  }

  test.each(siteReplies)(
    "counts two replies with the same words as two on $siteName",
    async ({ siteName, replyHtml }) => {
      const replies = await readReplies(siteName, replyHtml + replyHtml);

      expect(replies).toEqual(["AGREED", "AGREED"]);
    },
  );

  test.each(nestedReplies)(
    "counts one reply once when $siteName nests it",
    async ({ siteName, replyHtml }) => {
      const replies = await readReplies(siteName, replyHtml);

      expect(replies).toEqual(["AGREED"]);
    },
  );

  test("reads the whole ChatGPT message, wherever the reading mark is", async () => {
    const page = await browser.newPage();

    try {
      await page.setContent(chatGptMessagePage);

      const turns = await getPageThread(new PlaywrightTab(page));

      expect(turns).toEqual([
        {
          speaker: "You",
          text: "Sort these\n\n| Part | State |\n| Names | done |",
        },
        {
          speaker: "ChatGPT",
          text: "",
          status: "failed",
          error: "No response from ChatGPT.",
        },
      ]);
    } finally {
      await page.close();
    }
  });

  test("a failed ChatGPT reply names the whole message it failed to answer", async () => {
    const page = await browser.newPage();

    try {
      await page.setContent(chatGptMessagePage);

      const failedReply = await getFailedReply(new PlaywrightTab(page), false);

      expect(failedReply?.prompt).toBe(
        "Sort these | Part | State | | Names | done |",
      );
    } finally {
      await page.close();
    }
  });

  test("rewind sends the whole ChatGPT message again", async () => {
    const page = await browser.newPage();

    try {
      await page.setContent(chatGptMessagePage);
      await rewindLastPrompt(new PlaywrightTab(page));

      expect(await page.locator("textarea").inputValue()).toBe(
        "Sort these | Part | State | | Names | done |",
      );
    } finally {
      await page.close();
    }
  });

  const limitNotice =
    "You've reached your free search limit. Your access will reset in a few hours.";
  const limitNoticeHtml = `
    <div role="alert">
      <div>You've reached your free search limit</div>
      <div>Your access will reset in a few hours.</div>
      <button>Upgrade</button>
    </div>`;

  const perplexityComposerHtml = `
    <textarea aria-label="Ask anything…"></textarea>
    <button aria-label="Submit">Submit</button>
    <main></main>`;

  async function askPerplexity(page: Page): Promise<string> {
    const { reply } = await askOnOpenPage(
      { page: new PlaywrightTab(page), provider: getSiteByName("perplexity") },
      { prompt: "Name a harbor", timeoutMs: 3_000 },
    );

    return reply;
  }

  // The notice shows right on the click, before bridge starts to wait.
  const noticeOnSubmitHtml = perplexityComposerHtml.replace(
    'aria-label="Submit"',
    `aria-label="Submit" onclick="document.querySelector('[role=alert]').hidden = false"`,
  );
  const hiddenNoticeHtml = limitNoticeHtml.replace(
    'role="alert"',
    'role="alert" hidden',
  );
  const answerAfterSubmitHtml = perplexityComposerHtml.replace(
    'aria-label="Submit"',
    `aria-label="Submit" onclick="setTimeout(() => { document.querySelector('main').innerHTML = '<div class=prose>Haifa</div>' }, 800)"`,
  );

  test("stops at once when Perplexity says the free limit is reached", async () => {
    const page = await browser.newPage();

    try {
      await page.setContent(noticeOnSubmitHtml + hiddenNoticeHtml);

      await expect(askPerplexity(page)).rejects.toThrow(
        `Perplexity failed: ${limitNotice}`,
      );
    } finally {
      await page.close();
    }
  });

  test("a limit notice from an earlier ask does not refuse a new answer", async () => {
    const page = await browser.newPage();

    try {
      await page.setContent(answerAfterSubmitHtml + limitNoticeHtml);

      expect(await askPerplexity(page)).toBe("Haifa");
    } finally {
      await page.close();
    }
  });

  test("a timeout names the limit notice that was there before the ask", async () => {
    const page = await browser.newPage();

    try {
      await page.setContent(perplexityComposerHtml + limitNoticeHtml);

      await expect(askPerplexity(page)).rejects.toThrow(
        `The page shows: ${limitNotice}`,
      );
    } finally {
      await page.close();
    }
    // The ask itself waits 3 seconds, and a busy computer needs time on top.
  }, 15_000);

  // The words are what each site really showed.
  test.each([
    {
      siteName: "deepseek",
      checkHtml: "<div>Please verify you're human to continue.</div>",
      namedReason: "Please verify you're human",
    },
    {
      siteName: "arena",
      checkHtml:
        '<div role="dialog"><h2>Security Verification</h2><p>Please complete this quick security check to continue.</p></div>',
      namedReason: "Please complete this quick security check",
    },
  ])("a timeout says that $siteName asks for a human check", async (site) => {
    const page = await browser.newPage();

    try {
      await page.setContent(site.checkHtml);

      await expect(
        getSiteByName(site.siteName).waitForReply(
          new PlaywrightTab(page),
          [],
          500,
        ),
      ).rejects.toThrow(`The page shows: ${site.namedReason}. When`);
    } finally {
      await page.close();
    }
  });

  test("a timeout on a page without a human check stays a plain timeout", async () => {
    const page = await browser.newPage();

    try {
      await page.setContent("<div>New chat</div>");

      await expect(
        getSiteByName("deepseek").waitForReply(
          new PlaywrightTab(page),
          [],
          500,
        ),
      ).rejects.toThrow(
        // An Error here compares the whole message, so nothing may follow it.
        new Error("Timed out waiting for a new Deepseek reply after 500ms"),
      );
    } finally {
      await page.close();
    }
  });

  test("lists whole Duck.ai titles and opens the chat a title names", async () => {
    const page = await browser.newPage();
    const tab = new PlaywrightTab(page);

    try {
      await page.setContent(`
        <button>New Chat</button>
        <div data-testid="ChatsList">
          <div role="button">TypeScript basics for work</div>
          <div role="button" onclick="document.querySelector('[data-testid=user-message]').innerHTML = '<p>opened</p>'">
            TypeScript generics
            explained
          </div>
          <div role="button"><span>My iPhone battery question</span><span>Today</span></div>
        </div>
        <div data-testid="user-message"></div>`);

      const conversations = await listConversations(tab);
      const titles = conversations.map(function getTitle(conversation) {
        return conversation.title;
      });

      expect(titles).toEqual([
        "TypeScript basics for work",
        "TypeScript generics explained",
        "My iPhone battery question",
      ]);

      await openConversation(tab, "TypeScript generics explained");

      expect(await page.locator("p").textContent()).toBe("opened");
    } finally {
      await page.close();
    }
  });

  test("waits until the named Duck.ai chat replaces the open one", async () => {
    const page = await browser.newPage();

    try {
      await page.setContent(`
        <button>New Chat</button>
        <div data-testid="ChatsList"><div role="button">Harbor notes</div></div>
        <div data-testid="user-message"><p>Another chat</p></div>`);
      // Each click draws its own chat a moment later, as Duck.ai does.
      await page.evaluate(function drawChatAfterClick() {
        document.addEventListener("click", function drawLater(click) {
          setTimeout(function drawClickedChat() {
            const openChat = document.querySelector(
              '[data-testid="user-message"]',
            );

            if (openChat == null) {
              return;
            }

            if (click.target instanceof HTMLButtonElement) {
              openChat.innerHTML = "";
              return;
            }

            openChat.innerHTML = "<p>Harbor notes</p>";
          }, 700);
        });
      });
      await openConversation(new PlaywrightTab(page), "Harbor notes");

      expect(await page.locator("p").textContent()).toBe("Harbor notes");
    } finally {
      await page.close();
    }
  });

  test("a previous Duck.ai chat that is drawn late never counts as the named one", async () => {
    const page = await browser.newPage();

    try {
      await page.setContent(`
        <button>New Chat</button>
        <div data-testid="ChatsList"><div role="button">Harbor notes</div></div>
        <main></main>`);
      await page.evaluate(function drawChats() {
        const openChat = document.querySelector("main");

        if (openChat == null) {
          return;
        }

        const previousChatTimer = setTimeout(function drawPreviousChat() {
          openChat.innerHTML =
            '<div data-testid="user-message"><p>Another chat</p></div>';
        }, 1_000);

        document.addEventListener("click", function openClickedChat(click) {
          if (click.target instanceof HTMLButtonElement) {
            clearTimeout(previousChatTimer);
            return;
          }

          setTimeout(function drawNamedChat() {
            openChat.innerHTML =
              '<div data-testid="user-message"><p>Harbor notes</p></div>';
          }, 2_500);
        });
      });
      await openConversation(new PlaywrightTab(page), "Harbor notes");

      expect(await page.locator("p").textContent()).toBe("Harbor notes");
    } finally {
      await page.close();
    }
  }, 15_000);

  test("stops when a click on the Duck.ai title leaves the open chat there", async () => {
    const page = await browser.newPage();

    try {
      await page.setContent(`
        <button onclick="document.querySelector('p').textContent = 'Another chat, still writing'">New Chat</button>
        <div data-testid="ChatsList"><div role="button">Harbor notes</div></div>
        <div data-testid="user-message"><p>Another chat</p></div>`);

      await expect(
        openConversation(new PlaywrightTab(page), "Harbor notes"),
      ).rejects.toThrow("The Duck.ai chat did not open. Nothing was sent.");
    } finally {
      await page.close();
    }
  }, 15_000);

  test("opens a renamed Duck.ai chat that is already the open one", async () => {
    const page = await browser.newPage();

    try {
      await page.setContent(`
        <button onclick="document.querySelector('main').textContent = ''">New Chat</button>
        <div data-testid="ChatsList">
          <div role="button" onclick="document.querySelector('main').innerHTML = document.querySelector('template').innerHTML">Harbor notes</div>
        </div>
        <template><div data-testid="user-message"><p>First words</p></div></template>
        <main><div data-testid="user-message"><p>First words</p></div></main>`);

      await openConversation(new PlaywrightTab(page), "Harbor notes");

      expect(await page.locator("main p").textContent()).toBe("First words");
    } finally {
      await page.close();
    }
  });

  test("opens no Duck.ai chat when two have the same title", async () => {
    const page = await browser.newPage();

    try {
      await page.setContent(`
        <div data-testid="ChatsList">
          <div role="button">Harbor notes</div>
          <div role="button">Harbor notes</div>
        </div>`);

      await expect(
        openConversation(new PlaywrightTab(page), "Harbor notes"),
      ).rejects.toThrow("2 Duck.ai chats have this title.");
    } finally {
      await page.close();
    }
  });

  test("waits for the Duck.ai list to be drawn before it reads it", async () => {
    const page = await browser.newPage();

    try {
      await page.setContent('<div data-testid="ChatsList"></div>');
      await page.evaluate(function drawChatLater() {
        setTimeout(function drawChat() {
          const chatList = document.querySelector('[data-testid="ChatsList"]');

          if (chatList != null) {
            chatList.innerHTML = '<div role="button">Harbor notes</div>';
          }
        }, 700);
      });

      const conversations = await listConversations(new PlaywrightTab(page));

      expect(conversations).toHaveLength(1);
    } finally {
      await page.close();
    }
  });
});
