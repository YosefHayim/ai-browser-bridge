import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  conversationFromGeminiLink,
  openConversation,
  pickGeminiConversationId,
} from "./gemini-conversations.ts";

describe("pickGeminiConversationId", () => {
  test("reads the id after /app/", () => {
    const id = pickGeminiConversationId(
      "https://gemini.google.com/app/kept?hl=en",
    );

    expect(id).toBe("kept");
    expect(pickGeminiConversationId("https://gemini.google.com/app")).toBe(
      undefined,
    );
  });
});

describe("conversationFromGeminiLink", () => {
  test("builds id, title, and href from a sidebar link", () => {
    const conversation = conversationFromGeminiLink(
      "/app/abc",
      "Hello\n  there",
    );

    expect(conversation).toEqual({
      id: "abc",
      title: "Hello there",
      href: "https://gemini.google.com/app/abc",
    });
  });
});

describe("openConversation", () => {
  test("opens a new chat and a named chat", async () => {
    const page = new VisitingPage("https://gemini.google.com/");

    await openConversation(page, undefined, true);
    await openConversation(page, "kept", false);

    expect(page.visits).toEqual([
      "https://gemini.google.com/app",
      "https://gemini.google.com/app/kept",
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
