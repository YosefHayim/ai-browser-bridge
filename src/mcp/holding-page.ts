// Stands in for one Chrome tab in the local MCP test.
// It remembers the last URL the server opened.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export class HoldingPage implements ChromeTab {
  private currentUrl: string;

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

  async fill(): Promise<boolean> {
    return true;
  }

  async clickFirst(): Promise<boolean> {
    return true;
  }

  async pressEnter(): Promise<void> {}

  async clickLabel(): Promise<boolean> {
    return false;
  }

  async evaluate<Expected>(): Promise<Expected> {
    return [] as Expected;
  }

  async close(): Promise<void> {}
}
