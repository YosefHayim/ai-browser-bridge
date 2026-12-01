// Defines a Chrome tab and wraps one Playwright page as that tab.
// The rest of the bridge uses this tab and never talks to Playwright directly.

import type { Locator, Page } from "playwright-core";

export interface ChromeTab {
  url(): string;
  goto(url: string): Promise<void>;
  count(selector: string): Promise<number>;
  fill(selectors: readonly string[], prompt: string): Promise<boolean>;
  clickFirst(selectors: readonly string[]): Promise<boolean>;
  pressEnter(): Promise<void>;
  clickLabel(label: string): Promise<boolean>;
  evaluate<Expected>(browserFunction: () => Expected): Promise<Expected>;
  close(): Promise<void>;
}

export class PlaywrightTab implements ChromeTab {
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  url(): string {
    return this.page.url();
  }

  async goto(url: string): Promise<void> {
    await this.page.goto(url, { waitUntil: "domcontentloaded" });
  }

  async count(selector: string): Promise<number> {
    return await this.page.locator(selector).count();
  }

  async fill(selectors: readonly string[], prompt: string): Promise<boolean> {
    const locator = await this.findFirstUsable(selectors);
    const isComposerMissing = locator == null;

    if (isComposerMissing) return false;

    await locator.fill(prompt);

    return true;
  }

  async clickFirst(selectors: readonly string[]): Promise<boolean> {
    const locator = await this.findFirstUsable(selectors);
    const isButtonMissing = locator == null;

    if (isButtonMissing) return false;

    // Composer selectors vary, so fail fast on one candidate and try the next.
    const selectorClickTimeoutMilliseconds = 2_000;
    await locator.click({ timeout: selectorClickTimeoutMilliseconds });

    return true;
  }

  async pressEnter(): Promise<void> {
    await this.page.keyboard.press("Enter");
  }

  async clickLabel(label: string): Promise<boolean> {
    const roles = ["menuitemradio", "option", "radio", "menuitem"] as const;

    for (const role of roles) {
      const locator = this.page.getByRole(role, { name: label, exact: true });
      const matchingCount = await locator.count();

      if (matchingCount == 0) continue;

      await locator.first().click({ timeout: 2_000 });

      return true;
    }

    return false;
  }

  async evaluate<Expected>(browserFunction: () => Expected): Promise<Expected> {
    return await this.page.evaluate(browserFunction);
  }

  async close(): Promise<void> {
    await this.page.close();
  }

  private async findFirstUsable(
    selectors: readonly string[],
  ): Promise<Locator | undefined> {
    for (const selector of selectors) {
      const locator = this.page.locator(selector).first();
      const matchingCount = await locator.count();
      const isAbsent = matchingCount == 0;

      if (isAbsent) continue;

      const isVisible = await locator.isVisible();
      const isHidden = isVisible == false;

      if (isHidden) continue;

      return locator;
    }

    return undefined;
  }
}
