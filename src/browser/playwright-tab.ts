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
  private filledComposer?: Locator;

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
    this.filledComposer = locator;

    return true;
  }

  async clickFirst(selectors: readonly string[]): Promise<boolean> {
    const locator = await this.findFirstUsable(selectors);
    const isButtonMissing = locator == null;

    if (isButtonMissing) return false;

    // The first visible Send button can be covered. Enter still submits the composer.
    const selectorClickTimeoutMilliseconds = 2_000;

    try {
      await locator.click({ timeout: selectorClickTimeoutMilliseconds });
    } catch {
      return false;
    }

    return true;
  }

  async pressEnter(): Promise<void> {
    // Enter belongs to the composer that was just filled.
    // The page keyboard can hit another control and leave the thread.
    const composer = this.filledComposer;

    if (composer == null) {
      await this.page.keyboard.press("Enter");

      return;
    }

    await composer.press("Enter");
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
      const locator = this.page.locator(selector);
      const matchingCount = await locator.count();
      // A thread can keep a hidden text box ahead of the visible composer.
      // The box at the bottom of this ChatGPT page is the second match.
      let index = 0;

      while (index < matchingCount) {
        const candidate = locator.nth(index);
        const isVisible = await candidate.isVisible();

        index += 1;

        if (isVisible) return candidate;
      }
    }

    return undefined;
  }
}
