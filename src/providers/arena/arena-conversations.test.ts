import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  openConversation,
  parseArenaConversation,
  parseArenaConversationId,
} from "./arena-conversations.ts";

describe("parseArenaConversationId", () => {
  test("reads the id after /c/", () => {
    const id = parseArenaConversationId("https://arena.ai/c/kept?x=1");

    expect(id).toBe("kept");
    expect(
      parseArenaConversationId("https://arena.ai/code/direct"),
    ).toBeUndefined();
  });
});

describe("parseArenaConversation", () => {
  test("builds id, title, and href from a sidebar link", () => {
    const conversation = parseArenaConversation("/c/abc", "Hello\n  there");

    expect(conversation).toEqual({
      id: "abc",
      title: "Hello there",
      href: "https://arena.ai/c/abc",
    });
  });
});

describe("openConversation", () => {
  test("opens Direct and a named chat", async () => {
    const page = new VisitingPage("https://arena.ai/");

    await openConversation(page, undefined, true);
    await openConversation(page, "kept", false);

    expect(page.visits).toEqual([
      "https://arena.ai/code/direct",
      "https://arena.ai/code/direct",
    ]);
    expect(page.evaluated).toEqual(["clickArenaSidebarChat"]);
  });

  test("stays in the named chat when it is already open", async () => {
    const page = new VisitingPage("https://arena.ai/c/kept");

    await openConversation(page, "kept", false);

    expect(page.visits).toEqual([]);
    expect(page.evaluated).toEqual([]);
  });

  test("waits for the named chat's messages when its address changes first", async () => {
    const page = new VisitingPage("https://arena.ai/c/previous");

    page.messagesDelayMilliseconds = 700;

    await openConversation(page, "kept", false);

    expect(page.shownMessagesUrl()).toBe("https://arena.ai/c/kept");
  });

  test("waits while the previous chat is still the open one", async () => {
    const page = new VisitingPage("https://arena.ai/c/previous");

    page.openDelayMilliseconds = 700;

    await openConversation(page, "kept", false);

    expect(page.url()).toBe("https://arena.ai/c/kept");
  });

  test("stops when the previous chat stays open", async () => {
    const page = new VisitingPage("https://arena.ai/c/previous");

    page.openDelayMilliseconds = 60_000;

    await expect(openConversation(page, "kept", false)).rejects.toThrow(
      "The Arena chat did not open. Nothing was sent.",
    );
  }, 15_000);
});

class VisitingPage implements ChromeTab {
  readonly visits: string[] = [];
  readonly evaluated: string[] = [];
  openDelayMilliseconds = 0;
  messagesDelayMilliseconds = 0;
  private currentUrl: string;
  private clickedUrl = "";
  private openTime = Number.POSITIVE_INFINITY;

  constructor(currentUrl: string) {
    this.currentUrl = currentUrl;
  }

  url(): string {
    if (Date.now() >= this.openTime) {
      return this.clickedUrl;
    }

    return this.currentUrl;
  }

  async goto(url: string): Promise<void> {
    this.visits.push(url);
    this.currentUrl = url;
  }

  // The address of the chat whose messages are on the page right now.
  shownMessagesUrl(): string {
    if (Date.now() >= this.openTime + this.messagesDelayMilliseconds) {
      return this.clickedUrl;
    }

    return this.currentUrl;
  }

  async count(selector: string): Promise<number> {
    const isMessageCount = selector == "ol .prose";

    if (isMessageCount && this.shownMessagesUrl().includes("/c/") == false) {
      return 0;
    }

    return 1;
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

  // The page function run here is the click on a chat in the sidebar.
  async evaluate(
    browserFunction: (argument: never) => never,
    chatId?: unknown,
  ): Promise<never> {
    this.evaluated.push(browserFunction.name);
    this.clickedUrl = `https://arena.ai/c/${chatId}`;
    this.openTime = Date.now() + this.openDelayMilliseconds;

    return true as never;
  }

  async close(): Promise<void> {}
}
