// Stands in for the attached Chrome in the ask tests.
// Every page request returns the same tab.

import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { FakeChromeTab } from "./fake-chrome-tab.ts";

export class FakeChrome implements AttachedChrome {
  readonly page = new FakeChromeTab("https://chatgpt.com/");

  async findOrOpenPage(): Promise<ChromeTab> {
    return this.page;
  }

  async findOrOpenMatchingPage(): Promise<ChromeTab> {
    return this.page;
  }

  async findOpenPage(
    isWantedUrl: (url: string) => boolean,
  ): Promise<ChromeTab | null> {
    if (isWantedUrl(this.page.url())) {
      return this.page;
    }

    return null;
  }

  async focusOpenPage(
    isWantedUrl: (url: string) => boolean,
  ): Promise<ChromeTab | null> {
    return await this.findOpenPage(isWantedUrl);
  }

  async openPage(url: string): Promise<ChromeTab> {
    await this.page.goto(url);
    return this.page;
  }

  async openSeparatePage(url: string): Promise<ChromeTab> {
    return await this.openPage(url);
  }

  onDisconnected(_listener: () => void): void {}

  async disconnect(): Promise<void> {}
}
