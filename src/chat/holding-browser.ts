// Stands in for the attached Chrome in the ask tests.
// Every page request returns the same tab.

import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { HoldingPage } from "./holding-page.ts";

export class HoldingBrowser implements AttachedChrome {
  readonly page = new HoldingPage("https://chatgpt.com/");

  async findOrOpenPage(): Promise<ChromeTab> {
    return this.page;
  }

  async findOrOpenMatchingPage(): Promise<ChromeTab> {
    return this.page;
  }

  async openPage(url: string): Promise<ChromeTab> {
    await this.page.goto(url);
    return this.page;
  }

  onDisconnected(): void {}

  async disconnect(): Promise<void> {}
}
