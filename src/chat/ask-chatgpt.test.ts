import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { openConversation } from "@/providers/chatgpt/chatgpt-conversations.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import type { ChatGptPage } from "@/providers/chatgpt/chatgpt-provider.ts";
import type { ComposerMenu } from "@/providers/chatgpt/composer-menu.ts";
import { requireComposerChoice } from "@/providers/chatgpt/composer-menu.ts";
import {
  pickSiteLabel,
  type SidebarConversation,
} from "@/providers/sites/chat-site.ts";
import { type AskTarget, askChatGpt, createChatAsk } from "./ask-chatgpt.ts";
import { HoldingBrowser } from "./holding-browser.ts";
import type { ReplyListener } from "./reply-listener.ts";

const earlierTurn =
  "The branch is two commits ahead and the notes below stay in the thread so they are not typed again. ";

describe("askChatGpt", () => {
  test("does not send a prompt that repeats the open thread", async () => {
    const chat = new ScriptedChat();
    const history = earlierTurn.repeat(4);

    chat.thread = [{ speaker: "ChatGPT", text: history }];

    await expect(
      askOnce(chat, `${history} Please keep all of that.`, "kept"),
    ).rejects.toThrow("Send only the new instruction");
    expect(chat.sent).toEqual([]);
  });

  test("sends a short quote of an earlier line", async () => {
    const chat = new ScriptedChat();
    const history = earlierTurn.repeat(4);

    chat.thread = [{ speaker: "ChatGPT", text: history }];

    await askOnce(chat, history.slice(0, 80), "kept");
    expect(chat.sent).toEqual([history.slice(0, 80)]);
  });

  test("continues one matching title", async () => {
    const chat = new ScriptedChat();

    chat.conversations = [
      createSidebarConversation("aaa", "Bridge notes"),
      createSidebarConversation("ccc", "Release checklist"),
    ];

    await askOnce(chat, "continue", undefined, { query: "Bridge notes" });
    expect(chat.opened).toEqual(["aaa"]);
    expect(chat.sent).toEqual(["continue"]);
  });

  test("continues a chat by its id without reading the chat list", async () => {
    const chat = new ScriptedChat();
    const conversationId = "6b170fb5-1111-4222-8333-944455556666";

    chat.listConversations = async function refuseToList() {
      throw new Error("The chat list was read.");
    };

    await askOnce(chat, "continue", undefined, { query: conversationId });
    expect(chat.opened).toEqual([conversationId]);
  });

  test("does not accept a reply from another conversation", async () => {
    const chat = new ScriptedChat();

    await expect(
      askChatGpt(
        { browser: new HoldingBrowser(), provider: chat },
        createChatAsk(
          "Reply with the two words blank slate.",
          undefined,
          true,
          undefined,
          undefined,
        ),
      ),
    ).rejects.toThrow("Nothing was accepted");
    expect(chat.sent).toEqual(["Reply with the two words blank slate."]);
  });

  test("accepts a new chat whose page shows line breaks as spaces", async () => {
    const chat = new ScriptedChat();

    chat.shownSentPrompt = "Answer in one word. What color is grass?";

    const answer = await askChatGpt(
      { browser: new HoldingBrowser(), provider: chat },
      createChatAsk(
        "Answer in one word.\n\nWhat color is grass?",
        undefined,
        true,
        undefined,
        undefined,
      ),
    );

    expect(answer.reply).toBe("ok");
  });

  test("passes the turn once the new chat has its id", async () => {
    const chat = new ScriptedChat();
    const passedTurns: string[] = [];

    chat.shownSentPrompt = "hello";
    chat.addressAfterSend = "https://chatgpt.com/c/fresh";

    const answer = await askChatGpt(
      { browser: new HoldingBrowser(), provider: chat },
      createChatAsk("hello", undefined, true, undefined, undefined),
      undefined,
      function passTurn() {
        passedTurns.push(chat.sent.join());
      },
    );

    expect(passedTurns).toEqual(["hello"]);
    expect(answer.conversationUrl).toBe("https://chatgpt.com/c/fresh");
  });

  test("closes its own tab once the reply is read, so tabs do not pile up", async () => {
    const chat = new ScriptedChat();
    const browser = new HoldingBrowser();

    chat.shownSentPrompt = "hello";
    chat.addressAfterSend = "https://chatgpt.com/c/fresh";

    const answer = await askChatGpt(
      { browser, provider: chat },
      createChatAsk("hello", undefined, true, undefined, undefined),
      undefined,
      function passTurn() {},
    );

    expect(answer.conversationUrl).toBe("https://chatgpt.com/c/fresh");
    expect(browser.page.wasClosed).toBe(true);
  });

  test("keeps the shared tab open after an ask in it", async () => {
    const chat = new ScriptedChat();
    const browser = new HoldingBrowser();

    chat.shownSentPrompt = "hello";
    chat.addressAfterSend = "https://chatgpt.com/c/fresh";

    await askChatGpt(
      { browser, provider: chat },
      createChatAsk("hello", undefined, true, undefined, undefined),
    );

    expect(browser.page.wasClosed).toBe(false);
  });

  test("passes the turn only once ChatGPT saved the new chat", async () => {
    const chat = new ScriptedChat();
    const passedAddresses: string[] = [];

    chat.shownSentPrompt = "hello";
    chat.addressAfterSend =
      "https://chatgpt.com/c/local-chatgpt%3A6a1f0c3e-1b2c-4d5e-8f90-123456789abc";
    chat.savedAddress = "https://chatgpt.com/c/saved";

    const answer = await askChatGpt(
      { browser: new HoldingBrowser(), provider: chat },
      createChatAsk("hello", undefined, true, undefined, undefined),
      undefined,
      function passTurn() {
        const sentTab = chat.lastPage;

        if (sentTab == null) {
          throw new Error("No tab got the prompt.");
        }

        passedAddresses.push(sentTab.url());
      },
    );

    expect(passedAddresses).toEqual(["https://chatgpt.com/c/saved"]);
    expect(answer.conversationUrl).toBe("https://chatgpt.com/c/saved");
  });

  test("stops when several titles match and does not send", async () => {
    const chat = new ScriptedChat();

    chat.conversations = [
      createSidebarConversation("aaa", "Bridge notes"),
      createSidebarConversation("bbb", "Bridge plan"),
    ];

    await expect(
      askOnce(chat, "continue", undefined, { query: "bridge" }),
    ).rejects.toThrow("Pass an id");
    expect(chat.sent).toEqual([]);
    expect(chat.opened).toEqual([]);
  });

  test("chooses a model the page lists and refuses one it does not", async () => {
    const chat = new ScriptedChat();

    chat.models = ["North", "South"];

    await askOnce(chat, "continue", "kept", { model: "north" });
    expect(chat.chosen).toEqual(["model:North"]);
    expect(chat.sent).toEqual(["continue"]);

    chat.sent.length = 0;
    chat.chosen.length = 0;

    await expect(
      askOnce(chat, "continue", "kept", { model: "West" }),
    ).rejects.toThrow("West is not a model on this page");
    expect(chat.sent).toEqual([]);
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
  thread: PageTurn[] = [];
  shownSentPrompt: string | null = null;
  addressAfterSend: string | null = null;
  // Where the tab goes a moment after the send, as ChatGPT saves a new chat.
  savedAddress: string | null = null;
  lastPage: ChromeTab | null = null;

  async isSignedIn(): Promise<boolean> {
    return true;
  }

  async openConversation(
    page: ChromeTab,
    conversationId?: string,
    startNew?: boolean,
  ): Promise<void> {
    if (conversationId != null) {
      this.opened.push(conversationId);
    }

    await openConversation(page, conversationId, startNew);
  }

  async listConversations(): Promise<SidebarConversation[]> {
    return this.conversations;
  }

  async sendPrompt(page: ChromeTab, prompt: string): Promise<void> {
    this.sent.push(prompt);

    const addressAfterSend = this.addressAfterSend;

    if (addressAfterSend != null) {
      await page.goto(addressAfterSend);
    }

    this.lastPage = page;

    const savedAddress = this.savedAddress;

    if (savedAddress != null) {
      setTimeout(function saveNewChat() {
        void page.goto(savedAddress);
      }, 100);
    }

    const shownSentPrompt = this.shownSentPrompt;
    const showsSentPrompt = shownSentPrompt != null;

    if (showsSentPrompt) {
      this.thread.push({ speaker: "You", text: shownSentPrompt });
    }
  }

  async listComposerChoices(
    _page: ChromeTab,
    menu: ComposerMenu,
  ): Promise<string[]> {
    if (menu == "model") {
      return this.models;
    }

    return this.reasoningLevels;
  }

  async chooseComposerChoice(
    _page: ChromeTab,
    menu: ComposerMenu,
    choiceName: string,
  ): Promise<void> {
    let choices = this.reasoningLevels;

    if (menu == "model") {
      choices = this.models;
    }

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

  async getThread(): Promise<PageTurn[]> {
    return this.thread;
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
}

function createSidebarConversation(
  id: string,
  title: string,
): SidebarConversation {
  return { id, title, href: `https://chatgpt.com/c/${id}` };
}

async function askOnce(
  chat: ScriptedChat,
  prompt: string,
  conversationId: string | undefined,
  target?: AskTarget,
): Promise<void> {
  const browser = new HoldingBrowser();

  await askChatGpt(
    { browser, provider: chat },
    createChatAsk(prompt, conversationId, false, undefined, undefined),
    target,
  );
}
