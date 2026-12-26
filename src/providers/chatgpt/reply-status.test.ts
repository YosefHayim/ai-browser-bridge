// Checks how bridge wait reads one reply from the saved copy and the open tab.

import { describe, expect, test } from "vitest";
import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { FailedReply } from "./failed-reply.ts";
import {
  closeFinishedChatTab,
  getReplyStatus,
  isChatGptConversationTab,
  parseReplyStatus,
} from "./reply-status.ts";

const chatId = "6a1f0c3e-1b2c-4d5e-8f90-123456789abc";
const chatUrl = `https://chatgpt.com/c/${chatId}`;

// Finds tabs among the ones it was given and opens none.
class OpenTabsChrome implements AttachedChrome {
  readonly tabs: readonly ChromeTab[];

  constructor(tabs: readonly ChromeTab[]) {
    this.tabs = tabs;
  }

  async findOrOpenPage(): Promise<ChromeTab> {
    throw new Error("The test Chrome opens no tabs.");
  }

  async findOrOpenMatchingPage(): Promise<ChromeTab> {
    throw new Error("The test Chrome opens no tabs.");
  }

  async findOpenPage(
    isWantedUrl: (url: string) => boolean,
  ): Promise<ChromeTab | null> {
    for (const tab of this.tabs) {
      if (isWantedUrl(tab.url())) {
        return tab;
      }
    }

    return null;
  }

  async focusOpenPage(): Promise<ChromeTab | null> {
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

interface ChatTabSetup {
  tabUrl: string;
  savedChatAttempt: unknown;
  banner?: FailedReply;
  shownPromptCount?: number;
}

// A ChatGPT tab whose API call gets the scripted attempt, whose banner read
// gets the scripted failed reply, or none, and which shows one prompt unless
// the setup says otherwise.
function createChatTab(setup: ChatTabSetup): ChromeTab {
  return createIdleTab({
    url() {
      return setup.tabUrl;
    },
    async evaluate(browserFunction) {
      const isBannerRead = browserFunction.name == "getFailedReplyBanner";

      if (isBannerRead) {
        return (setup.banner ?? null) as never;
      }

      const isPromptCount = browserFunction.name == "countShownPrompts";

      if (isPromptCount) {
        return (setup.shownPromptCount ?? 1) as never;
      }

      return setup.savedChatAttempt as never;
    },
  });
}

// The saved copy of a chat with one prompt and one answer in the given status.
function createSavedChatAttempt(answerStatus: string): unknown {
  const savedChat = {
    current_node: "answer",
    mapping: {
      root: { parent: null, message: null },
      prompt: {
        parent: "root",
        message: {
          id: "prompt",
          author: { role: "user" },
          content: { content_type: "text", parts: ["Hi"] },
          status: "finished_successfully",
          recipient: "all",
          metadata: {},
        },
      },
      answer: {
        parent: "prompt",
        message: {
          id: "answer",
          author: { role: "assistant" },
          content: { content_type: "text", parts: ["Hello there."] },
          status: answerStatus,
          recipient: "all",
          metadata: {},
        },
      },
    },
  };

  return {
    kind: "answered",
    http: { status: 200, bodyText: JSON.stringify(savedChat) },
  };
}

function createHttpAttempt(status: number): unknown {
  return { kind: "answered", http: { status, bodyText: "" } };
}

async function getStatusFromTabs(tabs: readonly ChromeTab[]) {
  return getReplyStatus(new OpenTabsChrome(tabs), chatId);
}

describe("getReplyStatus", () => {
  test("returns the answer once ChatGPT saved all of it", async () => {
    const chatTab = createChatTab({
      tabUrl: chatUrl,
      savedChatAttempt: createSavedChatAttempt("finished_successfully"),
    });

    await expect(getStatusFromTabs([chatTab])).resolves.toEqual({
      kind: "done",
      answer: "Hello there.",
    });
  });

  test("says a failure cannot be seen when no tab shows the chat", async () => {
    const homeTab = createChatTab({
      tabUrl: "https://chatgpt.com/",
      savedChatAttempt: createSavedChatAttempt("in_progress"),
    });

    await expect(getStatusFromTabs([homeTab])).resolves.toEqual({
      kind: "pending",
      canSeeFailure: false,
    });
  });

  test("keeps waiting while the open chat shows no failure", async () => {
    const chatTab = createChatTab({
      tabUrl: chatUrl,
      savedChatAttempt: createSavedChatAttempt("in_progress"),
    });

    await expect(getStatusFromTabs([chatTab])).resolves.toEqual({
      kind: "pending",
      canSeeFailure: true,
    });
  });

  test("reports the failure the open chat shows under the newest prompt", async () => {
    const chatTab = createChatTab({
      tabUrl: chatUrl,
      savedChatAttempt: createSavedChatAttempt("in_progress"),
      banner: {
        message: "Something went wrong.",
        prompt: "  Hi ",
        hasAnswerAfterPrompt: false,
      },
    });

    const replyStatus = await getStatusFromTabs([chatTab]);

    expect(replyStatus.kind).toBe("failed");
    expect(replyStatus).toMatchObject({
      error: expect.stringContaining(
        "ChatGPT failed to reply: Something went wrong.",
      ),
    });
  });

  test("ignores a failure shown under an older prompt", async () => {
    const chatTab = createChatTab({
      tabUrl: chatUrl,
      savedChatAttempt: createSavedChatAttempt("in_progress"),
      banner: {
        message: "Something went wrong.",
        prompt: "An older prompt",
        hasAnswerAfterPrompt: false,
      },
    });

    await expect(getStatusFromTabs([chatTab])).resolves.toEqual({
      kind: "pending",
      canSeeFailure: true,
    });
  });

  test("reports a reply saved as done when the open chat shows it failed", async () => {
    const chatTab = createChatTab({
      tabUrl: chatUrl,
      savedChatAttempt: createSavedChatAttempt("finished_successfully"),
      banner: {
        message: "Something went wrong.",
        prompt: "Hi",
        hasAnswerAfterPrompt: true,
      },
    });

    const replyStatus = await getStatusFromTabs([chatTab]);

    expect(replyStatus.kind).toBe("failed");
    expect(replyStatus).toMatchObject({
      error: expect.stringContaining(
        "ChatGPT failed to reply: Something went wrong.",
      ),
    });
  });

  test("returns a saved answer when the failure is under an older prompt or no tab shows the chat", async () => {
    const olderFailureTab = createChatTab({
      tabUrl: chatUrl,
      savedChatAttempt: createSavedChatAttempt("finished_successfully"),
      banner: {
        message: "Something went wrong.",
        prompt: "An older prompt",
        hasAnswerAfterPrompt: false,
      },
    });
    const homeTab = createChatTab({
      tabUrl: "https://chatgpt.com/",
      savedChatAttempt: createSavedChatAttempt("finished_successfully"),
    });
    const savedAnswer = { kind: "done", answer: "Hello there." };

    await expect(getStatusFromTabs([olderFailureTab])).resolves.toEqual(
      savedAnswer,
    );
    await expect(getStatusFromTabs([homeTab])).resolves.toEqual(savedAnswer);
  });

  test("ignores the banner of a tab opened before the newest prompt was sent", async () => {
    const failedBanner: FailedReply = {
      message: "Something went wrong.",
      prompt: "Hi",
      hasAnswerAfterPrompt: false,
    };

    for (const shownPromptCount of [0, 2]) {
      const outdatedTab = createChatTab({
        tabUrl: chatUrl,
        savedChatAttempt: createSavedChatAttempt("in_progress"),
        banner: failedBanner,
        shownPromptCount,
      });

      await expect(getStatusFromTabs([outdatedTab])).resolves.toEqual({
        kind: "pending",
        canSeeFailure: false,
      });
    }
  });

  test("says a failure cannot be seen on a tab that shows no chat", async () => {
    const blankTab = createIdleTab({
      url() {
        return chatUrl;
      },
      async evaluate(browserFunction) {
        const isPromptCount = browserFunction.name == "countShownPrompts";

        if (isPromptCount) {
          return null as never;
        }

        return createSavedChatAttempt("in_progress") as never;
      },
    });

    await expect(getStatusFromTabs([blankTab])).resolves.toEqual({
      kind: "pending",
      canSeeFailure: false,
    });
  });

  test("tells a refused sign-in check apart from a refused chat", async () => {
    const expectedStatuses = [
      { sessionStatus: 401, replyStatus: { kind: "signed-out" } },
      {
        sessionStatus: 403,
        replyStatus: { kind: "session-refused", httpStatus: 403 },
      },
      { sessionStatus: 503, replyStatus: { kind: "busy", reason: "HTTP 503" } },
    ];

    for (const expected of expectedStatuses) {
      const chatTab = createChatTab({
        tabUrl: chatUrl,
        savedChatAttempt: {
          kind: "session-failed",
          sessionStatus: expected.sessionStatus,
        },
      });

      await expect(getStatusFromTabs([chatTab])).resolves.toEqual(
        expected.replyStatus,
      );
    }
  });

  test("treats a chat saved before its first prompt as not saved yet", async () => {
    const promptlessChat = {
      current_node: "root",
      mapping: { root: { parent: null, message: null } },
    };
    const chatTab = createChatTab({
      tabUrl: chatUrl,
      savedChatAttempt: {
        kind: "answered",
        http: { status: 200, bodyText: JSON.stringify(promptlessChat) },
      },
    });

    await expect(getStatusFromTabs([chatTab])).resolves.toEqual({
      kind: "missing",
    });
  });

  test("reads each HTTP status ChatGPT answers", async () => {
    const expectedStatuses = [
      { httpStatus: 404, replyStatus: { kind: "missing" } },
      { httpStatus: 401, replyStatus: { kind: "signed-out" } },
      { httpStatus: 403, replyStatus: { kind: "refused", httpStatus: 403 } },
      { httpStatus: 408, replyStatus: { kind: "busy", reason: "HTTP 408" } },
      { httpStatus: 429, replyStatus: { kind: "busy", reason: "HTTP 429" } },
      { httpStatus: 503, replyStatus: { kind: "busy", reason: "HTTP 503" } },
      { httpStatus: 400, replyStatus: { kind: "refused", httpStatus: 400 } },
    ];

    for (const expected of expectedStatuses) {
      const chatTab = createChatTab({
        tabUrl: chatUrl,
        savedChatAttempt: createHttpAttempt(expected.httpStatus),
      });

      await expect(getStatusFromTabs([chatTab])).resolves.toEqual(
        expected.replyStatus,
      );
    }
  });

  test("waits out a page ChatGPT could not reach, or one that changed page", async () => {
    const unreachableTab = createChatTab({
      tabUrl: chatUrl,
      savedChatAttempt: { kind: "unreachable", reason: "Failed to fetch" },
    });
    const movingTab = createIdleTab({
      url() {
        return chatUrl;
      },
      async evaluate() {
        throw new Error(
          "page.evaluate: Execution context was destroyed, most likely because of a navigation",
        );
      },
    });

    await expect(getStatusFromTabs([unreachableTab])).resolves.toEqual({
      kind: "busy",
      reason: "Failed to fetch",
    });
    await expect(getStatusFromTabs([movingTab])).resolves.toMatchObject({
      kind: "busy",
    });
  });
});

describe("closeFinishedChatTab", () => {
  test("closes the tab of a chat whose reply was read, and no other tab", async () => {
    const closedTabUrls: string[] = [];
    const otherChatUrl = "https://chatgpt.com/c/other-chat";

    function createClosingTab(tabUrl: string): ChromeTab {
      return createIdleTab({
        url() {
          return tabUrl;
        },
        async close() {
          closedTabUrls.push(tabUrl);
        },
      });
    }

    const chrome = new OpenTabsChrome([
      createClosingTab(otherChatUrl),
      createClosingTab(chatUrl),
    ]);

    await closeFinishedChatTab(chrome, chatId);

    expect(closedTabUrls).toEqual([chatUrl]);
  });

  test("does nothing when no tab shows the chat", async () => {
    const chrome = new OpenTabsChrome([]);

    await expect(closeFinishedChatTab(chrome, chatId)).resolves.toBeUndefined();
  });
});

describe("isChatGptConversationTab", () => {
  test("finds only a ChatGPT tab whose path names the chat", () => {
    expect(isChatGptConversationTab(chatUrl, chatId)).toBe(true);
    expect(
      isChatGptConversationTab(
        `https://chatgpt.com/g/g-p-x/c/${chatId}`,
        chatId,
      ),
    ).toBe(true);
    expect(
      isChatGptConversationTab(`https://example.com/c/${chatId}`, chatId),
    ).toBe(false);
    expect(
      isChatGptConversationTab(`https://chatgpt.com/?q=/c/${chatId}`, chatId),
    ).toBe(false);
    expect(isChatGptConversationTab("https://chatgpt.com/", chatId)).toBe(
      false,
    );
  });
});

describe("parseReplyStatus", () => {
  test("reads every status the background Chrome process sends", () => {
    const unparsedStatuses = [
      { kind: "pending", canSeeFailure: false },
      { kind: "done", answer: "Hello there." },
      { kind: "failed", error: "ChatGPT failed to reply: Busy." },
      { kind: "missing" },
      { kind: "busy", reason: "HTTP 429" },
      { kind: "signed-out" },
      { kind: "refused", httpStatus: 400 },
      { kind: "session-refused", httpStatus: 403 },
    ];

    for (const unparsedStatus of unparsedStatuses) {
      expect(parseReplyStatus(unparsedStatus)).toEqual(unparsedStatus);
    }
  });

  test("refuses a status it cannot read", () => {
    const unreadableStatuses = [
      null,
      "done",
      { kind: "done" },
      { kind: "pending" },
      { kind: "refused", httpStatus: 400.5 },
      { kind: "refused", httpStatus: "400" },
      { kind: "session-refused" },
      { kind: "finished", answer: "Hello there." },
    ];

    for (const unreadableStatus of unreadableStatuses) {
      expect(() => parseReplyStatus(unreadableStatus)).toThrow(
        "Background Chrome process sent a wait status it could not read.",
      );
    }
  });
});
