// Runs each site's own page reader in a headless Chrome, on pages built like
// the site's chat. The tests skip when Chrome is not installed.

import { existsSync } from "node:fs";
import { type Browser, chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { listChromeExecutablePaths } from "@/browser/chrome-doctor.ts";
import { PlaywrightTab } from "@/browser/playwright-tab.ts";
import {
  listConversations,
  openConversation,
} from "@/providers/duck/duck-conversations.ts";
import { openNamedSite } from "./open-site.ts";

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

      return await openNamedSite(siteName).getReplies(new PlaywrightTab(page));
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

  test("lists whole Duck.ai titles and opens the chat a title names", async () => {
    const page = await browser.newPage();
    const tab = new PlaywrightTab(page);

    try {
      await page.setContent(`
        <div data-testid="ChatsList">
          <div role="button">TypeScript basics for work</div>
          <div role="button" onclick="document.title = 'opened'">
            TypeScript generics
            explained
          </div>
          <div role="button"><span>My iPhone battery question</span><span>Today</span></div>
        </div>
        <div data-testid="user-message"><p>Hello</p></div>`);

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

      expect(await page.title()).toBe("opened");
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
