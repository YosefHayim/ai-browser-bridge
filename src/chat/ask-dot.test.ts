import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { ReplyListener } from "@/chat/reply-listener.ts";
import type { DotMessage } from "@/providers/chatgpt/dot-thread.ts";
import { askDotOnPage, openDotPage, waitForDotPageId } from "./ask-dot.ts";

const fastTiming = { quietMilliseconds: 30, pollMilliseconds: 5 };
let messageCount = 0;

function createDotMessage(
  isOurs: boolean,
  text: string,
  choices: string[] = [],
): DotMessage {
  messageCount += 1;

  return { id: `message-${messageCount}`, isOurs, text, choices };
}

interface DotPageSetup {
  earlierMessages: DotMessage[];
  // The messages the page shows this many milliseconds after the prompt was sent.
  getLaterMessages(sentForMilliseconds: number): DotMessage[];
  isTypingShown?: (sentForMilliseconds: number) => boolean;
}

// A Dot page that shows the earlier thread, then each later step once the prompt is sent.
function createDotPage(setup: DotPageSetup): ChromeTab {
  let sentAt: number | null = null;

  return createIdleTab({
    async fill() {
      return true;
    },
    async clickFirst() {
      sentAt = Date.now();

      return true;
    },
    url() {
      return "https://chatgpt.com/dots/abc";
    },
    async evaluate(browserFunction) {
      if (browserFunction.name == "getDotMessages") {
        if (sentAt == null) return setup.earlierMessages as never;

        return [...setup.getLaterMessages(Date.now() - sentAt)] as never;
      }

      if (browserFunction.name == "isDotWorking") {
        if (sentAt == null || setup.isTypingShown == null)
          return false as never;

        return setup.isTypingShown(Date.now() - sentAt) as never;
      }

      return undefined as never;
    },
  });
}

function createSimpleDotPage(
  earlierMessages: DotMessage[],
  laterMessages: DotMessage[],
): ChromeTab {
  return createDotPage({
    earlierMessages,
    getLaterMessages() {
      return [...earlierMessages, ...laterMessages];
    },
  });
}

describe("askDotOnPage", () => {
  const writtenNotes: string[] = [];

  beforeEach(() => {
    writtenNotes.length = 0;
    vi.spyOn(process.stderr, "write").mockImplementation(
      function keepNote(note) {
        writtenNotes.push(String(note));

        return true;
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("returns the full answer past the checking bubble, with its chips", async () => {
    const page = createSimpleDotPage(
      [createDotMessage(false, "Dot posted this on its own.")],
      [
        createDotMessage(true, "Is the invoice paid?"),
        createDotMessage(false, "Checking…"),
        createDotMessage(false, "Yes, it was paid.", ["Thanks", "Show it"]),
      ],
    );

    const reply = await askDotOnPage(
      page,
      { prompt: "Is the invoice paid?" },
      fastTiming,
    );

    expect(reply.reply).toBe("Yes, it was paid.");
    expect(reply.choices).toEqual(["Thanks", "Show it"]);
  });

  test("refuses an answer when our prompt never showed on the page", async () => {
    const page = createSimpleDotPage(
      [createDotMessage(false, "Dot posted this on its own.")],
      [createDotMessage(false, "Another post by Dot.")],
    );

    await expect(
      askDotOnPage(
        page,
        { prompt: "Is the invoice paid?", timeoutMs: 100 },
        fastTiming,
      ),
    ).rejects.toThrow("Dot did not finish answering within 0 seconds.");
  });

  test("does not take an older identical prompt as ours", async () => {
    const page = createSimpleDotPage(
      [
        createDotMessage(true, "Is the invoice paid?"),
        createDotMessage(false, "Old answer."),
      ],
      [],
    );

    await expect(
      askDotOnPage(
        page,
        { prompt: "Is the invoice paid?", timeoutMs: 100 },
        fastTiming,
      ),
    ).rejects.toThrow("Dot did not finish answering within 0 seconds.");
  });

  test("finds our message by its id when the same prompt was sent before", async () => {
    const oldPrompt = createDotMessage(true, "Is the invoice paid?");
    const oldAnswer = createDotMessage(false, "Old answer.");
    const earlierMessages = [oldPrompt, oldAnswer];
    const page = createSimpleDotPage(earlierMessages, [
      createDotMessage(true, "Is the invoice paid?"),
      createDotMessage(false, "New answer."),
    ]);

    const reply = await askDotOnPage(
      page,
      { prompt: "Is the invoice paid?" },
      fastTiming,
    );

    expect(reply.reply).toBe("New answer.");
  });

  test("stays correct when older history loads above the thread while waiting", async () => {
    const earlierMessages = [
      createDotMessage(true, "Is the invoice paid?"),
      createDotMessage(false, "Old answer."),
    ];
    const olderHistory = [
      createDotMessage(true, "Is the invoice paid?"),
      createDotMessage(false, "Much older answer."),
      createDotMessage(false, "Dot posted this long ago."),
    ];
    const sentMessages = [
      createDotMessage(true, "Is the invoice paid?"),
      createDotMessage(false, "New answer."),
    ];
    const page = createDotPage({
      earlierMessages,
      getLaterMessages(sentForMilliseconds) {
        const isHistoryLoaded = sentForMilliseconds > 10;

        if (isHistoryLoaded) {
          return [...olderHistory, ...earlierMessages, ...sentMessages];
        }

        return [...earlierMessages, ...sentMessages];
      },
    });

    const reply = await askDotOnPage(
      page,
      { prompt: "Is the invoice paid?" },
      fastTiming,
    );

    expect(reply.reply).toBe("New answer.");
  });

  test("gives the listener the answer that replaces a shorter checking bubble", async () => {
    const heard: string[] = [];

    class HeardReplies extends ReplyListener {
      override async receive(reply: string): Promise<void> {
        heard.push(reply);
      }
    }

    const earlierMessages: DotMessage[] = [];
    const sentPrompt = createDotMessage(true, "Is the invoice paid?");
    const checking = createDotMessage(false, "Checking the mailbox now…");
    const answer = createDotMessage(false, "Yes.");
    const page = createDotPage({
      earlierMessages,
      getLaterMessages(sentForMilliseconds) {
        if (sentForMilliseconds < 15) return [sentPrompt, checking];

        return [sentPrompt, answer];
      },
    });

    const reply = await askDotOnPage(
      page,
      { prompt: "Is the invoice paid?", listener: new HeardReplies() },
      fastTiming,
    );

    expect(reply.reply).toBe("Yes.");
    expect(heard[0]).toBe("Checking the mailbox now…");
    expect(heard.at(-1)).toBe("Yes.");
  });

  test("takes the second bubble when it comes inside the quiet wait", async () => {
    const sentPrompt = createDotMessage(true, "Is the invoice paid?");
    const checking = createDotMessage(false, "Checking…");
    const answer = createDotMessage(false, "Yes, it was paid.");
    const page = createDotPage({
      earlierMessages: [],
      getLaterMessages(sentForMilliseconds) {
        if (sentForMilliseconds < 15) return [sentPrompt, checking];

        return [sentPrompt, checking, answer];
      },
    });

    const reply = await askDotOnPage(
      page,
      { prompt: "Is the invoice paid?" },
      fastTiming,
    );

    expect(reply.reply).toBe("Yes, it was paid.");
  });

  test("settles on the first bubble when the second comes after a long quiet gap", async () => {
    const sentPrompt = createDotMessage(true, "Is the invoice paid?");
    const checking = createDotMessage(false, "Checking…");
    const answer = createDotMessage(false, "Yes, it was paid.");
    const page = createDotPage({
      earlierMessages: [],
      getLaterMessages(sentForMilliseconds) {
        if (sentForMilliseconds < 300) return [sentPrompt, checking];

        return [sentPrompt, checking, answer];
      },
    });

    const reply = await askDotOnPage(
      page,
      { prompt: "Is the invoice paid?" },
      fastTiming,
    );

    expect(reply.reply).toBe("Checking…");
    expect(writtenNotes.join("")).toContain("may be an interim bubble");
  });

  test("waits while the typing indicator shows, and prints no note", async () => {
    const sentPrompt = createDotMessage(true, "Is the invoice paid?");
    const checking = createDotMessage(false, "Checking…");
    const answer = createDotMessage(false, "Yes, it was paid.");
    const page = createDotPage({
      earlierMessages: [],
      getLaterMessages(sentForMilliseconds) {
        if (sentForMilliseconds < 300) return [sentPrompt, checking];

        return [sentPrompt, checking, answer];
      },
      isTypingShown(sentForMilliseconds) {
        return sentForMilliseconds < 305;
      },
    });

    const reply = await askDotOnPage(
      page,
      { prompt: "Is the invoice paid?" },
      fastTiming,
    );

    expect(reply.reply).toBe("Yes, it was paid.");
    expect(writtenNotes.join("")).toBe("");
  });
});

describe("openDotPage", () => {
  function createChromeThatOpens(tab: ChromeTab): {
    browser: AttachedChrome;
    openedUrls: string[];
  } {
    const openedUrls: string[] = [];
    const browser: AttachedChrome = {
      async findOrOpenPage() {
        throw new Error("The user's own ChatGPT tab must not be used.");
      },
      async findOrOpenMatchingPage() {
        throw new Error("The user's own ChatGPT tab must not be used.");
      },
      async findOpenPage() {
        return null;
      },
      async focusOpenPage() {
        return null;
      },
      async openPage(url) {
        openedUrls.push(url);

        return tab;
      },
      async openSeparatePage() {
        throw new Error("Not used.");
      },
      onDisconnected() {},
      async disconnect() {},
    };

    return { browser, openedUrls };
  }

  test("opens Dot in the bridge's own tab and checks the page it reached", async () => {
    let currentUrl = "https://chatgpt.com/";
    const tab = createIdleTab({
      url() {
        return currentUrl;
      },
      async goto(url) {
        currentUrl = url;
      },
      async count() {
        return 1;
      },
      async evaluate() {
        return "abc~def_1" as never;
      },
    });
    const { browser, openedUrls } = createChromeThatOpens(tab);

    await openDotPage(browser);

    expect(openedUrls).toEqual(["https://chatgpt.com/"]);
    expect(currentUrl).toBe("https://chatgpt.com/dots/abc~def_1");
  });

  test("refuses to type when the page is not Dot's page", async () => {
    const tab = createIdleTab({
      url() {
        return "https://chatgpt.com/auth/login";
      },
      async count() {
        return 1;
      },
      async evaluate() {
        return "abc" as never;
      },
    });
    const { browser } = createChromeThatOpens(tab);

    await expect(openDotPage(browser)).rejects.toThrow("Nothing was sent.");
  });
});

describe("waitForDotPageId", () => {
  test("says the account has no Dot when the sidebar shows none", async () => {
    const page = createIdleTab({
      url() {
        return "https://chatgpt.com/";
      },
      async count() {
        return 1;
      },
      async evaluate() {
        return "" as never;
      },
    });

    await expect(waitForDotPageId(page, 30)).rejects.toThrow(
      "This ChatGPT account has no Dot.",
    );
  });

  test.each([
    ["a path", "../settings"],
    ["a query", "abc?x=1"],
    ["a space", "abc def"],
    ["a very long id", "a".repeat(101)],
  ])("treats an id with %s as no Dot", async (_caseName, badId) => {
    const page = createIdleTab({
      async count() {
        return 1;
      },
      async evaluate() {
        return badId as never;
      },
    });

    await expect(waitForDotPageId(page, 30)).rejects.toThrow(
      "This ChatGPT account has no Dot.",
    );
  });

  test("returns the id from the sidebar", async () => {
    const page = createIdleTab({
      async evaluate() {
        return "abc~def" as never;
      },
    });

    await expect(waitForDotPageId(page, 30)).resolves.toBe("abc~def");
  });
});
