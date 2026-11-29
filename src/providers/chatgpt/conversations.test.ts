import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/browser-controller.ts";
import { openConversation } from "./conversations.ts";

class NavigationPage implements ChromeTab {
  readonly navigations: string[] = [];
  private currentUrl: string;

  constructor(currentUrl: string) {
    this.currentUrl = currentUrl;
  }

  url(): string {
    return this.currentUrl;
  }

  async goto(url: string): Promise<void> {
    this.currentUrl = url;
    this.navigations.push(url);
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

  async evaluate<Expected>(): Promise<Expected> {
    return [] as Expected;
  }

  async close(): Promise<void> {}
}

describe("openConversation", () => {
  test("opens the home page from an existing Conversation", async () => {
    const page = new NavigationPage("https://chatgpt.com/c/existing");

    await openConversation(page);

    expect(page.navigations).toEqual(["https://chatgpt.com/"]);
  });

  test("keeps the requested Conversation open", async () => {
    const page = new NavigationPage("https://chatgpt.com/c/wanted");

    await openConversation(page, "wanted");

    expect(page.navigations).toEqual([]);
  });
});
