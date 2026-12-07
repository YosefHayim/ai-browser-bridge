// Stands in for one Chrome tab in the local MCP test.
// It remembers the last URL the server opened.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export class HoldingPage implements ChromeTab {
  private currentUrl: string;
  private filledText = "";

  constructor(url: string) {
    this.currentUrl = url;
  }

  url(): string {
    return this.currentUrl;
  }

  async goto(url: string): Promise<void> {
    this.currentUrl = url;
  }

  async count(): Promise<number> {
    return 0;
  }

  async fill(_selectors: readonly string[], prompt: string): Promise<boolean> {
    this.filledText = prompt;

    return true;
  }

  async clickFirst(): Promise<boolean> {
    return true;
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

  async evaluate<Argument, Expected>(
    browserFunction: (argument: Argument) => Expected | Promise<Expected>,
  ): Promise<Expected> {
    const isGetPageTurns = browserFunction.name == "getPageTurns";
    const hasConversation = this.currentUrl.includes("/c/");
    const hasPrompt = this.filledText.length > 0;

    if (isGetPageTurns && hasConversation && hasPrompt) {
      const turns = [{ speaker: "You", text: this.filledText }];

      return turns as Expected;
    }

    return [] as Expected;
  }

  async close(): Promise<void> {}
}
