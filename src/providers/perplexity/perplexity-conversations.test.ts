import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  conversationFromPerplexityLink,
  openConversation,
  pickPerplexityConversationId,
} from "./perplexity-conversations.ts";

describe("pickPerplexityConversationId", () => {
  test("reads the id after /session/ or /search/", () => {
    expect(
      pickPerplexityConversationId("https://www.perplexity.ai/search/kept"),
    ).toBe("kept");
    expect(
      pickPerplexityConversationId("https://www.perplexity.ai/session/kept"),
    ).toBe("kept");
    expect(
      pickPerplexityConversationId("https://www.perplexity.ai/"),
    ).toBeUndefined();
  });
});

describe("conversationFromPerplexityLink", () => {
  test("builds id, title, and href from a sidebar link", () => {
    const conversation = conversationFromPerplexityLink(
      "/search/abc",
      "Hello\n  there",
    );

    expect(conversation).toEqual({
      id: "abc",
      title: "Hello there",
      href: "https://www.perplexity.ai/search/abc",
    });
  });
});

describe("openConversation", () => {
  test("opens a new chat and a named chat", async () => {
    const page = new VisitingPage("https://www.perplexity.ai/search/older");

    await openConversation(page, undefined, true);
    await openConversation(page, "kept", false);
    await openConversation(
      page,
      "https://www.perplexity.ai/search/older",
      false,
    );

    expect(page.visits).toEqual([
      "https://www.perplexity.ai/",
      "https://www.perplexity.ai/session/kept",
      "https://www.perplexity.ai/search/older",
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
