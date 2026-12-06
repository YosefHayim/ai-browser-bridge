import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  conversationFromDeepSeekLink,
  openConversation,
  pickDeepSeekConversationId,
} from "./deepseek-conversations.ts";

describe("pickDeepSeekConversationId", () => {
  test("reads the id after /a/chat/s/", () => {
    const id = pickDeepSeekConversationId(
      "https://chat.deepseek.com/a/chat/s/kept?x=1",
    );

    expect(id).toBe("kept");
    expect(pickDeepSeekConversationId("https://chat.deepseek.com/")).toBe(
      undefined,
    );
  });
});

describe("conversationFromDeepSeekLink", () => {
  test("builds id, title, and href from a sidebar link", () => {
    const conversation = conversationFromDeepSeekLink(
      "/a/chat/s/abc",
      "Hello\n  there",
    );

    expect(conversation).toEqual({
      id: "abc",
      title: "Hello there",
      href: "https://chat.deepseek.com/a/chat/s/abc",
    });
  });
});

describe("openConversation", () => {
  test("opens a new chat and a named chat", async () => {
    const page = new VisitingPage("https://chat.deepseek.com/a/chat/s/older");

    await openConversation(page, undefined, true);
    await openConversation(page, "kept", false);

    expect(page.visits).toEqual([
      "https://chat.deepseek.com/",
      "https://chat.deepseek.com/a/chat/s/kept",
    ]);
  });
});

class VisitingPage implements ChromeTab {
  readonly visits: string[] = [];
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
  }

  async count(): Promise<number> {
    return 0;
  }

  async fill(): Promise<boolean> {
    return false;
  }

  async clickFirst(): Promise<boolean> {
    return false;
  }

  async pressEnter(): Promise<void> {}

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

  async evaluate(): Promise<never> {
    return undefined as never;
  }

  async close(): Promise<void> {}
}
