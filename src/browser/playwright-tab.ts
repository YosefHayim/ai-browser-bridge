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
  pressEscape(): Promise<void>;
  clickLabel(label: string): Promise<boolean>;
  clickText(label: string): Promise<boolean>;
  hover(selector: string): Promise<boolean>;
  setInputFiles(selector: string, paths: readonly string[]): Promise<boolean>;
  pickFiles?(
    clickSelectors: readonly string[],
    paths: readonly string[],
  ): Promise<boolean>;
  evaluate<Argument, Expected>(
    browserFunction: (argument: Argument) => Expected | Promise<Expected>,
    argument?: Argument,
  ): Promise<Expected>;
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

  async pressEscape(): Promise<void> {
    await this.page.keyboard.press("Escape");
  }

  async clickText(label: string): Promise<boolean> {
    const roles = ["menuitem", "button", "option"] as const;

    for (const role of roles) {
      const locator = this.page.getByRole(role, { name: label, exact: false });
      const didClick = await this.clickVisible(locator);

      if (didClick) return true;
    }

    return await this.clickVisible(
      this.page.getByText(label, { exact: false }),
    );
  }

  async hover(selector: string): Promise<boolean> {
    const locator = this.page.locator(selector).first();
    const matchingCount = await locator.count();

    if (matchingCount == 0) return false;

    try {
      await locator.hover({ timeout: 2_000 });
    } catch {
      return false;
    }

    return true;
  }

  async setInputFiles(
    selector: string,
    paths: readonly string[],
  ): Promise<boolean> {
    // The composer file input stays hidden. Playwright can still set its files.
    // The composer file input is the last match. An earlier input can be a hidden template.
    const locator = this.page.locator(selector).last();
    const matchingCount = await locator.count();

    if (matchingCount == 0) return false;

    await locator.setInputFiles([...paths]);

    return true;
  }

  async pickFiles(
    clickSelectors: readonly string[],
    paths: readonly string[],
  ): Promise<boolean> {
    const attachButton = await this.findFirstUsable(clickSelectors);
    const isAttachButtonMissing = attachButton == null;

    if (isAttachButtonMissing) return false;

    try {
      const [chooser] = await Promise.all([
        this.page.waitForEvent("filechooser", { timeout: 10_000 }),
        attachButton.click({ timeout: 2_000 }),
      ]);

      await chooser.setFiles([...paths]);
    } catch {
      return false;
    }

    return true;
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

  async evaluate<Argument, Expected>(
    browserFunction: (argument: Argument) => Expected | Promise<Expected>,
    argument?: Argument,
  ): Promise<Expected> {
    // Playwright's evaluate overloads reject a generic argument.
    const evaluate = this.page.evaluate.bind(this.page) as (
      pageFunction: (argument: Argument) => Expected | Promise<Expected>,
      pageArgument?: Argument,
    ) => Promise<Expected>;

    if (argument === undefined) return await evaluate(browserFunction);

    return await evaluate(browserFunction, argument);
  }

  async close(): Promise<void> {
    await this.page.close();
  }

  private async clickVisible(locator: Locator): Promise<boolean> {
    const matchingCount = await locator.count();
    let index = 0;

    while (index < matchingCount) {
      const candidate = locator.nth(index);

      index += 1;

      const isVisible = await candidate.isVisible();

      if (isVisible == false) continue;

      try {
        await candidate.click({ timeout: 2_000 });
      } catch {
        continue;
      }

      return true;
    }

    return false;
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

// Playwright throws this when the page navigates during an evaluate call.
// The page is still there, so the caller reads it again on the next poll.
export function isNavigationError(error: unknown): boolean {
  if (error instanceof Error == false) return false;

  return error.message.includes("Execution context was destroyed");
}
