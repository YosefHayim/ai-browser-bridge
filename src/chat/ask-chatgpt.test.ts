import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { appendExchange } from "@/chat/exchange-log.ts";
import { HoldingBrowser } from "@/mcp/holding-browser.ts";
import { openConversation } from "@/providers/chatgpt/chatgpt-conversations.ts";
import type { ChatGptPage } from "@/providers/chatgpt/chatgpt-provider.ts";
import type { ComposerMenu } from "@/providers/chatgpt/composer-menu.ts";
import { requireComposerChoice } from "@/providers/chatgpt/composer-menu.ts";
import {
  pickSiteLabel,
  type SidebarConversation,
} from "@/providers/sites/chat-site.ts";
import { type AskTarget, askChatGpt, createChatAsk } from "./ask-chatgpt.ts";
import type { ReplyListener } from "./reply-listener.ts";

const earlierTurn =
  "The branch is two commits ahead and the notes below stay in the thread so they are not typed again. ";

describe("askChatGpt", () => {
  test("does not send a prompt that repeats the open thread", async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), "bridge-ask-"));
    const chat = new ScriptedChat();
    const history = earlierTurn.repeat(4);

    try {
      await appendExchange(repoRoot, {
        at: "2026-12-01T00:00:01.000Z",
        turnId: "kept-turn",
        conversationId: "kept",
        from: "chatgpt",
        to: "terminal",
        text: history,
      });

      await expect(
        askOnce(chat, repoRoot, `${history} Please keep all of that.`, "kept"),
      ).rejects.toThrow("Send only the new instruction");
      expect(chat.sent).toEqual([]);
    } finally {
      await rm(repoRoot, { recursive: true, force: true });
    }
  });

  test("sends a short quote of an earlier line", async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), "bridge-ask-"));
    const chat = new ScriptedChat();
    const history = earlierTurn.repeat(4);

    try {
      await appendExchange(repoRoot, {
        at: "2026-12-01T00:00:01.000Z",
        turnId: "kept-turn",
        conversationId: "kept",
        from: "chatgpt",
        to: "terminal",
        text: history,
      });

      await askOnce(chat, repoRoot, history.slice(0, 80), "kept");
      expect(chat.sent).toEqual([history.slice(0, 80)]);
    } finally {
      await rm(repoRoot, { recursive: true, force: true });
    }
  });

  test("continues one matching title", async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), "bridge-ask-"));
    const chat = new ScriptedChat();

    chat.conversations = [
      createSidebarConversation("aaa", "Bridge notes"),
      createSidebarConversation("ccc", "Release checklist"),
    ];

    try {
      await askOnce(chat, repoRoot, "continue", undefined, {
        query: "Bridge notes",
      });
      expect(chat.opened).toEqual(["aaa"]);
      expect(chat.sent).toEqual(["continue"]);
    } finally {
      await rm(repoRoot, { recursive: true, force: true });
    }
  });

  test("does not accept a reply from another conversation", async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), "bridge-ask-"));
    const chat = new ScriptedChat();

    try {
      await expect(
        askChatGpt(
          { browser: new HoldingBrowser(), provider: chat, repoRoot },
          createChatAsk(
            "Reply with the two words blank slate.",
            undefined,
            true,
            undefined,
            undefined,
          ),
          "terminal",
        ),
      ).rejects.toThrow("Nothing was accepted");
      expect(chat.sent).toEqual(["Reply with the two words blank slate."]);
    } finally {
      await rm(repoRoot, { recursive: true, force: true });
    }
  });

  test("stops when several titles match and does not send", async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), "bridge-ask-"));
    const chat = new ScriptedChat();

    chat.conversations = [
      createSidebarConversation("aaa", "Bridge notes"),
      createSidebarConversation("bbb", "Bridge plan"),
    ];

    try {
      await expect(
        askOnce(chat, repoRoot, "continue", undefined, { query: "bridge" }),
      ).rejects.toThrow("Pass an id");
      expect(chat.sent).toEqual([]);
      expect(chat.opened).toEqual([]);
    } finally {
      await rm(repoRoot, { recursive: true, force: true });
    }
  });

  test("chooses a model the page lists and refuses one it does not", async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), "bridge-ask-"));
    const chat = new ScriptedChat();

    chat.models = ["North", "South"];

    try {
      await askOnce(chat, repoRoot, "continue", "kept", { model: "north" });
      expect(chat.chosen).toEqual(["model:North"]);
      expect(chat.sent).toEqual(["continue"]);

      chat.sent.length = 0;
      chat.chosen.length = 0;

      await expect(
        askOnce(chat, repoRoot, "continue", "kept", { model: "West" }),
      ).rejects.toThrow("West is not a model on this page");
      expect(chat.sent).toEqual([]);
    } finally {
      await rm(repoRoot, { recursive: true, force: true });
    }
  });
});

class ScriptedChat implements ChatGptPage {
  readonly id = "chatgpt" as const;
  readonly label = pickSiteLabel(this.id);
  readonly homeUrl = "https://chatgpt.com/";
  readonly sent: string[] = [];
  readonly opened: string[] = [];
  readonly chosen: string[] = [];
  models: string[] = [];
  reasoningLevels: string[] = [];
  conversations: SidebarConversation[] = [];

  async isSignedIn(): Promise<boolean> {
    return true;
  }

  async openConversation(
    page: ChromeTab,
    conversationId?: string,
    startNew?: boolean,
  ): Promise<void> {
    if (conversationId != null) this.opened.push(conversationId);

    await openConversation(page, conversationId, startNew);
  }

  async listConversations(): Promise<SidebarConversation[]> {
    return this.conversations;
  }

  async sendPrompt(_page: ChromeTab, prompt: string): Promise<void> {
    this.sent.push(prompt);
  }

  async listComposerChoices(
    _page: ChromeTab,
    menu: ComposerMenu,
  ): Promise<string[]> {
    if (menu == "model") return this.models;

    return this.reasoningLevels;
  }

  async chooseComposerChoice(
    _page: ChromeTab,
    menu: ComposerMenu,
    choiceName: string,
  ): Promise<void> {
    let choices = this.reasoningLevels;

    if (menu == "model") choices = this.models;

    const chosenChoice = requireComposerChoice(menu, choiceName, choices);

    this.chosen.push(`${menu}:${chosenChoice}`);
  }

  async chooseModel(page: ChromeTab, choiceName: string): Promise<void> {
    await this.chooseComposerChoice(page, "model", choiceName);
  }

  async stopReply(): Promise<void> {}

  async getReplies(): Promise<string[]> {
    return [];
  }

  async getThread(): Promise<[]> {
    return [];
  }

  async waitForReply(
    page: ChromeTab,
    _previousReplies: readonly string[],
    _timeoutMs: number,
    _listener?: ReplyListener,
  ): Promise<string> {
    if (page.url().includes("/c/") == false) {
      await page.goto("https://chatgpt.com/c/kept");
    }

    return "ok";
  }

  async openPluginsPage(): Promise<void> {}
}

function createSidebarConversation(
  id: string,
  title: string,
): SidebarConversation {
  return { id, title, href: `https://chatgpt.com/c/${id}` };
}

async function askOnce(
  chat: ScriptedChat,
  repoRoot: string,
  prompt: string,
  conversationId: string | undefined,
  target?: AskTarget,
): Promise<void> {
  const browser = new HoldingBrowser();

  await askChatGpt(
    { browser, provider: chat, repoRoot },
    createChatAsk(prompt, conversationId, false, undefined, undefined),
    "terminal",
    target,
  );
}
