import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  isDuckChromeLabel,
  openConversation,
  parseDuckConversation,
  parseDuckConversationId,
} from "./duck-conversations.ts";

describe("parseDuckConversationId", () => {
  test("reads a title and ignores the home address", () => {
    expect(parseDuckConversationId("harbor notes")).toBe("harbor notes");
    expect(parseDuckConversationId("https://duck.ai/chat")).toBeUndefined();
    expect(parseDuckConversationId("https://duck.ai/chat/")).toBeUndefined();
    expect(parseDuckConversationId("https://duck.ai/chat/kept")).toBe("kept");
    expect(
      parseDuckConversationId("https://duck.ai/chat?chatID=kept&x=1"),
    ).toBe("kept");
  });
});

describe("parseDuckConversation", () => {
  test("keeps a chat title and drops the New Chat control", () => {
    expect(parseDuckConversation("Hello\n  there")).toEqual({
      id: "Hello there",
      title: "Hello there",
      href: "https://duck.ai/chat",
    });
    expect(isDuckChromeLabel("New Chat⌘ + ⇧ + O")).toBe(true);
    expect(parseDuckConversation("New Chat")).toBeUndefined();
  });
});

describe("openConversation", () => {
  test("opens a new chat", async () => {
    const page = new VisitingPage("https://example.com/");

    await openConversation(page, undefined, true);

    expect(page.visits).toEqual(["https://duck.ai/chat"]);
  });

  test("opens a chat from its id", async () => {
    const page = new VisitingPage("https://example.com/");
    const chatId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

    page.userMessages = 1;

    await openConversation(page, chatId, false);

    expect(page.visits).toEqual([`https://duck.ai/chat?chatID=${chatId}`]);
  });

  test("stops when the chat with this id shows no messages", async () => {
    const page = new VisitingPage("https://example.com/");
    const chatId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

    await expect(openConversation(page, chatId, false)).rejects.toThrow(
      "The Duck.ai chat did not open. Nothing was sent.",
    );
  }, 15_000);

  test("stops when Duck.ai opens another chat than the one with this id", async () => {
    const page = new VisitingPage("https://example.com/");
    const chatId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

    page.userMessages = 1;
    page.redirectUrl = "https://duck.ai/chat?chatID=another";

    await expect(openConversation(page, chatId, false)).rejects.toThrow(
      "The Duck.ai chat did not open. Nothing was sent.",
    );
  });

  test("clicks New Chat when this tab already has a turn", async () => {
    const page = new VisitingPage("https://duck.ai/chat");

    page.userMessages = 1;

    await openConversation(page, undefined, true);

    expect(page.evaluated).toEqual(["clickNewDuckChat"]);
  });
});

class VisitingPage implements ChromeTab {
  readonly visits: string[] = [];
  readonly evaluated: string[] = [];
  userMessages = 0;
  redirectUrl = "";
  private currentUrl: string;

  constructor(currentUrl: string) {
    this.currentUrl = currentUrl;
  }

  url(): string {
    return this.currentUrl;
  }

  async goto(url: string): Promise<void> {
    this.visits.push(url);
    this.currentUrl = url;

    if (this.redirectUrl.length > 0) {
      this.currentUrl = this.redirectUrl;
    }
  }

  async count(selector: string): Promise<number> {
    if (selector.includes("user-message")) {
      return this.userMessages;
    }

    return 0;
  }

  async fill(): Promise<boolean> {
    return false;
  }

  async clickFirst(): Promise<boolean> {
    return false;
  }

  async pressEnter(): Promise<void> {}

  async pressEscape(): Promise<void> {}

  async clickLabel(): Promise<boolean> {
    return false;
  }

  async clickText(): Promise<boolean> {
    return false;
  }

  async hover(): Promise<boolean> {
    return false;
  }

  async setInputFiles(): Promise<boolean> {
    return false;
  }

  async evaluate(browserFunction: { name: string }): Promise<never> {
    this.evaluated.push(browserFunction.name);

    return true as never;
  }

  async close(): Promise<void> {}
}
