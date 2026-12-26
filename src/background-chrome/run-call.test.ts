import { describe, expect, test } from "vitest";
import type {
  ChromeCall,
  RetryCall,
  ThreadCall,
} from "@/background-chrome/call.ts";
import { runBackgroundChromeCall } from "@/background-chrome/run-call.ts";
import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const savedChatId = "6a1f0c3e-1b2c-4d5e-8f90-123456789abc";
const unsavedChatId = `local-chatgpt:${savedChatId}`;

// Stands in for a Chrome with several open tabs. It never opens a new one.
// calledTabMethods keeps which open-tab lookup each call used, in order.
class OpenTabsChrome implements AttachedChrome {
  readonly tabs: readonly ChromeTab[];
  readonly calledTabMethods: string[] = [];

  constructor(tabs: readonly ChromeTab[]) {
    this.tabs = tabs;
  }

  async findOrOpenPage(): Promise<ChromeTab> {
    return createIdleTab();
  }

  async findOrOpenMatchingPage(): Promise<ChromeTab> {
    return createIdleTab();
  }

  async findOpenPage(
    isWantedUrl: (url: string) => boolean,
  ): Promise<ChromeTab | null> {
    this.calledTabMethods.push("findOpenPage");

    return this.findTab(isWantedUrl);
  }

  async focusOpenPage(
    isWantedUrl: (url: string) => boolean,
  ): Promise<ChromeTab | null> {
    this.calledTabMethods.push("focusOpenPage");

    return this.findTab(isWantedUrl);
  }

  private findTab(isWantedUrl: (url: string) => boolean): ChromeTab | null {
    for (const tab of this.tabs) {
      if (isWantedUrl(tab.url())) {
        return tab;
      }
    }

    return null;
  }

  async openPage(): Promise<ChromeTab> {
    throw new Error("The test Chrome opens no tabs.");
  }

  async openSeparatePage(): Promise<ChromeTab> {
    throw new Error("The test Chrome opens no tabs.");
  }

  onDisconnected(): void {}

  async disconnect(): Promise<void> {}
}

interface WatchedTab {
  tab: ChromeTab;
  readFunctionNames: string[];
}

// A tab on another site whose address ends in the same conversation id.
function createForeignTab(tabUrl: string): WatchedTab {
  const readFunctionNames: string[] = [];
  const tab = createIdleTab({
    url() {
      return tabUrl;
    },
    async evaluate(browserFunction) {
      readFunctionNames.push(browserFunction.name);

      return null as never;
    },
  });

  return { tab, readFunctionNames };
}

// A ChatGPT tab on the conversation that shows no failed reply.
function createQuietChatTab(tabUrl: string): WatchedTab {
  const readFunctionNames: string[] = [];
  const tab = createIdleTab({
    url() {
      return tabUrl;
    },
    async evaluate(browserFunction) {
      readFunctionNames.push(browserFunction.name);

      switch (browserFunction.name) {
        case "clickRetryOnFailedReply":
          return "missing-banner" as never;
        case "getFailedReplyBanner":
          return null as never;
        default:
          return [] as never;
      }
    },
  });

  return { tab, readFunctionNames };
}

describe("runBackgroundChromeCall retry", () => {
  test("never clicks a tab on another site whose address ends in the id", async () => {
    const foreignTab = createForeignTab(`https://example.com/c/${savedChatId}`);
    const browser = new OpenTabsChrome([foreignTab.tab]);
    const retryCall: RetryCall = {
      kind: "retry",
      address: {},
      conversationId: savedChatId,
    };

    await expect(
      runBackgroundChromeCall(browser, retryCall, undefined),
    ).rejects.toThrow(
      "No open tab shows this conversation. Nothing was retried.",
    );
    expect(foreignTab.readFunctionNames).toEqual([]);
  });

  test("uses the ChatGPT tab when a tab on another site comes first", async () => {
    const foreignTab = createForeignTab(`https://example.com/c/${savedChatId}`);
    const chatTab = createQuietChatTab(
      `https://chatgpt.com/c/${savedChatId}?model=auto`,
    );
    const browser = new OpenTabsChrome([foreignTab.tab, chatTab.tab]);
    const retryCall: RetryCall = {
      kind: "retry",
      address: {},
      conversationId: savedChatId,
    };

    await expect(
      runBackgroundChromeCall(browser, retryCall, undefined),
    ).rejects.toThrow("This conversation has no failed reply to retry.");
    expect(foreignTab.readFunctionNames).toEqual([]);
    expect(chatTab.readFunctionNames).toContain("clickRetryOnFailedReply");
    // Retry clicks, so it brings the tab to the front.
    expect(browser.calledTabMethods).toEqual(["focusOpenPage"]);
  });
});

describe("runBackgroundChromeCall retry on a ChatGPT address", () => {
  test("never clicks a tab that has the id only in its query or hash", async () => {
    const queryTab = createQuietChatTab(
      `https://chatgpt.com/?q=/c/${savedChatId}`,
    );
    const hashTab = createQuietChatTab(
      `https://chatgpt.com/#/c/${savedChatId}`,
    );
    const browser = new OpenTabsChrome([queryTab.tab, hashTab.tab]);
    const retryCall: RetryCall = {
      kind: "retry",
      address: {},
      conversationId: savedChatId,
    };

    await expect(
      runBackgroundChromeCall(browser, retryCall, undefined),
    ).rejects.toThrow(
      "No open tab shows this conversation. Nothing was retried.",
    );
    expect(queryTab.readFunctionNames).toEqual([]);
    expect(hashTab.readFunctionNames).toEqual([]);
  });
});

describe("runBackgroundChromeCall thread of an unsaved chat", () => {
  test("never reads a tab on another site whose address ends in the id", async () => {
    const foreignTab = createForeignTab(
      `https://example.com/c/local-chatgpt%3A${savedChatId}`,
    );
    const browser = new OpenTabsChrome([foreignTab.tab]);
    const threadCall: ThreadCall = {
      kind: "thread",
      address: {},
      query: unsavedChatId,
      readsSavedCopy: true,
    };

    await expect(
      runBackgroundChromeCall(browser, threadCall, undefined),
    ).rejects.toThrow(
      "No open tab shows this conversation, and ChatGPT has not saved it yet.",
    );
    expect(foreignTab.readFunctionNames).toEqual([]);
    // A thread only reads, so it never brings a tab to the front.
    expect(browser.calledTabMethods).toEqual(["findOpenPage"]);
  });
});

describe("runBackgroundChromeCall on a site that cannot do the work", () => {
  const claude = { provider: "claude" };
  const refusedCalls: { call: ChromeCall; refusal: string }[] = [
    {
      call: { kind: "retry", address: claude, conversationId: savedChatId },
      refusal: "Retry stays on ChatGPT.",
    },
    {
      call: {
        kind: "reply-status",
        address: claude,
        conversationId: savedChatId,
      },
      refusal: "Wait stays on ChatGPT.",
    },
    {
      call: {
        kind: "projects",
        address: claude,
        action: { name: "list", dryRun: false },
      },
      refusal: "Projects stays on ChatGPT.",
    },
    {
      call: {
        kind: "desk",
        address: claude,
        deskAction: { name: "list-loose" },
      },
      refusal: "ChatGPT desk stays on ChatGPT.",
    },
    {
      call: {
        kind: "desk",
        address: { provider: "gemini" },
        deskAction: { name: "setup-connector", connectorName: "Drive" },
        connectorUrl: "https://example.com",
      },
      refusal: "Pass --provider claude or --provider grok to add a connector.",
    },
  ];

  test.each(refusedCalls)("$refusal", async ({ call, refusal }) => {
    const browser = new OpenTabsChrome([]);

    await expect(runBackgroundChromeCall(browser, call)).rejects.toThrow(
      refusal,
    );
    expect(browser.calledTabMethods).toEqual([]);
  });
});

describe("runBackgroundChromeCall thread by title", () => {
  test.each([
    {
      provider: "claude",
      chatAddress: `https://claude.ai/chat/${savedChatId}`,
    },
    {
      provider: "chatgpt",
      chatAddress: `https://chatgpt.com/c/${savedChatId}`,
    },
  ])(
    "opens the $provider chat the title names",
    async ({ provider, chatAddress }) => {
      const visits: string[] = [];
      const siteTab = createListedChatTab(chatAddress, visits);
      const browser = new OpenTabsChrome([siteTab]);
      const threadCall: ThreadCall = {
        kind: "thread",
        address: { provider },
        query: "Bridge notes",
      };

      browser.findOrOpenPage = async function openSiteTab() {
        return siteTab;
      };

      const turns = await runBackgroundChromeCall(
        browser,
        threadCall,
        undefined,
      );

      expect(visits).toEqual([chatAddress]);
      expect(turns).toEqual([{ speaker: "You", text: "Hello" }]);
    },
  );
});

// A site tab whose sidebar lists one chat, "Bridge notes", with one turn in it.
function createListedChatTab(chatAddress: string, visits: string[]): ChromeTab {
  return createIdleTab({
    async goto(address) {
      visits.push(address);
    },
    async count() {
      return 1;
    },
    async evaluate(browserFunction) {
      switch (browserFunction.name) {
        case "getSidebarLinks":
        case "getConversationLinks":
          return [
            { id: savedChatId, title: "Bridge notes", href: chatAddress },
          ] as never;
        case "getClaudeTurns":
        case "getPageTurns":
          return [{ speaker: "You", text: "Hello" }] as never;
        default:
          return null as never;
      }
    },
  });
}
