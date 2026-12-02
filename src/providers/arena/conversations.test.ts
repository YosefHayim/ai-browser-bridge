import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  conversationFromArenaLink,
  openConversation,
  readArenaConversationId,
} from "./conversations.ts";

describe("readArenaConversationId", () => {
  test("reads the id after /c/", () => {
    const id = readArenaConversationId("https://arena.ai/c/kept?x=1");

    expect(id).toBe("kept");
    expect(
      readArenaConversationId("https://arena.ai/code/direct"),
    ).toBeUndefined();
  });
});

describe("conversationFromArenaLink", () => {
  test("builds id, title, and href from a sidebar link", () => {
    const conversation = conversationFromArenaLink("/c/abc", "Hello\n  there");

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
      "https://arena.ai/c/kept",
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
