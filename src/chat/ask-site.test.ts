import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import type {
  ChatSite,
  SidebarConversation,
  SiteId,
} from "@/providers/sites/chat-site.ts";
import { askSite } from "./ask-site.ts";
import { HoldingBrowser } from "./holding-browser.ts";

const bridgeNotesId = "6a1f0c3e-1b2c-4d5e-8f90-123456789abc";
const releaseId = "7b2a1d4f-2c3d-4e6f-9a01-23456789abcd";

const listedConversations: SidebarConversation[] = [
  { id: bridgeNotesId, title: "Bridge notes", href: "" },
  { id: releaseId, title: "Release checklist", href: "" },
  { id: "plan-1", title: "launch-plan-for-2026", href: "" },
  { id: "plan-2", title: "Review this plan", href: "" },
];

// Stands in for one site. It keeps which chats were opened and what was sent.
class ScriptedSite implements ChatSite {
  readonly id: SiteId;
  readonly label = "Scripted";
  readonly homeUrl = "https://claude.ai/new";
  readonly opened: (string | undefined)[] = [];
  readonly sent: string[] = [];
  thread: PageTurn[] = [];
  signedIn = true;

  constructor(id: SiteId) {
    this.id = id;
  }

  async isSignedIn(): Promise<boolean> {
    return this.signedIn;
  }

  async openConversation(
    _page: ChromeTab,
    conversationId?: string,
  ): Promise<void> {
    this.opened.push(conversationId);
  }

  async listConversations(): Promise<SidebarConversation[]> {
    if (this.signedIn == false) {
      return [];
    }

    return listedConversations;
  }

  async sendPrompt(_page: ChromeTab, prompt: string): Promise<void> {
    this.sent.push(prompt);
  }

  async getReplies(): Promise<string[]> {
    return [];
  }

  async waitForReply(): Promise<string> {
    return "ok";
  }

  async getThread(): Promise<PageTurn[]> {
    return this.thread;
  }
}

async function continueChat(site: ScriptedSite, query: string): Promise<void> {
  await askSite(
    { browser: new HoldingBrowser(), provider: site },
    { prompt: "continue" },
    { query },
  );
}

describe("askSite", () => {
  test("continues the chat a title names", async () => {
    const claude = new ScriptedSite("claude");

    await continueChat(claude, "Bridge notes");

    expect(claude.opened).toEqual([bridgeNotesId]);
    expect(claude.sent).toEqual(["continue"]);
  });

  test("sends nothing when no chat has that title", async () => {
    const claude = new ScriptedSite("claude");

    await expect(continueChat(claude, "Quarterly budget")).rejects.toThrow(
      'No conversation matches "Quarterly budget".',
    );
    expect(claude.sent).toEqual([]);
  });

  test.each([
    { askedChat: "bridge", openedId: bridgeNotesId },
    { askedChat: "launch-plan-for-2026", openedId: "plan-1" },
  ])("the title $askedChat opens its chat", async ({ askedChat, openedId }) => {
    const claude = new ScriptedSite("claude");

    await continueChat(claude, askedChat);

    expect(claude.opened).toEqual([openedId]);
  });

  test.each([
    { askedChat: "rlst", refusal: "No conversation matches" },
    { askedChat: "internationalization", refusal: "No conversation matches" },
    { askedChat: "plan", refusal: "Several conversations match" },
  ])("sends nothing for $askedChat", async ({ askedChat, refusal }) => {
    const claude = new ScriptedSite("claude");

    await expect(continueChat(claude, askedChat)).rejects.toThrow(refusal);
    expect(claude.sent).toEqual([]);
  });

  test("says that the site is signed out when it lists no chats", async () => {
    const claude = new ScriptedSite("claude");

    claude.signedIn = false;

    await expect(continueChat(claude, "Bridge notes")).rejects.toThrow(
      "is not signed in",
    );
  });

  test("sends nothing when no Duck.ai chat has that title", async () => {
    const duck = new ScriptedSite("duck");

    await expect(continueChat(duck, "Quarterly budget")).rejects.toThrow(
      'No conversation matches "Quarterly budget".',
    );
    expect(duck.sent).toEqual([]);
  });

  test.each([
    { siteId: "claude", askedChat: "9c3b2e5a-3d4e-4f70-8b12-3456789abcde" },
    { siteId: "gemini", askedChat: "3f9a1c77be20d451" },
    {
      siteId: "perplexity",
      askedChat: "what-is-a-harbor-Qm3xT9aLRkO.pV2sN8dZ1w",
    },
    { siteId: "claude", askedChat: `https://claude.ai/chat/${releaseId}` },
    { siteId: "perplexity", askedChat: "https://www.perplexity.ai/search/a.b" },
  ] as const)(
    "opens $askedChat directly on $siteId, even when the list does not show it",
    async ({ siteId, askedChat }) => {
      const site = new ScriptedSite(siteId);

      await continueChat(site, askedChat);

      expect(site.opened).toEqual([askedChat]);
    },
  );

  test("sends nothing when the prompt repeats the open thread", async () => {
    const claude = new ScriptedSite("claude");
    const history = "The notes below stay in the thread. ".repeat(12);

    claude.thread = [{ speaker: "Claude", text: history }];

    await expect(
      askSite(
        { browser: new HoldingBrowser(), provider: claude },
        { prompt: `${history} Please keep that.` },
        { query: "Bridge notes" },
      ),
    ).rejects.toThrow("Send only the new instruction");
    expect(claude.sent).toEqual([]);
  });
});
