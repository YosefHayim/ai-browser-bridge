import {
  type Browser,
  type BrowserContext,
  chromium,
  type Locator,
  type Page,
} from "playwright-core";
import type {
  CdpConnectionSettings,
  ChromeProfileController,
  ChromeTab,
} from "./browser-controller.ts";
import { defaultDebugPort } from "./chrome-doctor.ts";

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

  async evaluate<Expected>(browserFunction: () => Expected): Promise<Expected> {
    return await this.page.evaluate(browserFunction);
  }

  async close(): Promise<void> {
    await this.page.close();
  }

  private async findFirstUsable(selectors: readonly string[]): Promise<Locator | undefined> {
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

export class PlaywrightChromeController implements ChromeProfileController {
  private readonly browser: Browser;
  private readonly browserContext: BrowserContext;

  private constructor(browser: Browser, browserContext: BrowserContext) {
    this.browser = browser;
    this.browserContext = browserContext;
  }

  static async connect(settings: CdpConnectionSettings): Promise<PlaywrightChromeController> {
    const endpoint = readEndpoint(settings);
    const browser = await chromium.connectOverCDP(endpoint, {
      isLocal: true,
      noDefaults: true,
    });
    // Chrome's first CDP context is the signed-in default profile context.
    const browserContext = browser.contexts()[0];
    const isContextMissing = browserContext == null;
    if (isContextMissing) {
      await browser.close();
      throw new Error("Chrome exposed no default browser context");
    }

    return new PlaywrightChromeController(browser, browserContext);
  }

  async findOrOpenPage(urlPrefix: string): Promise<ChromeTab> {
    function isMatchingPage(page: Page): boolean {
      return page.url().startsWith(urlPrefix);
    }

    const existingPage = this.browserContext.pages().find(isMatchingPage);
    const isPageMissing = existingPage == null;
    if (isPageMissing) return await this.openPage(urlPrefix);

    return new PlaywrightTab(existingPage);
  }

  async openPage(url: string): Promise<ChromeTab> {
    const page = await this.browserContext.newPage();
    await page.goto(url, { waitUntil: "domcontentloaded" });
    return new PlaywrightTab(page);
  }

  async disconnect(): Promise<void> {
    // For an attached CDP browser, close() disconnects this handle; it does not quit Chrome.
    await this.browser.close();
  }
}

function readEndpoint(settings: CdpConnectionSettings): string {
  const cdpUrl = settings.cdpUrl;
  const hasCdpUrl = cdpUrl != null;
  if (hasCdpUrl) return cdpUrl;

  // The HTTP endpoint serves the current browser WebSocket URL. The "chrome" channel reads
  // a DevToolsActivePort file that can go stale after a debugging session ends.
  const debugPort = settings.debugPort ?? defaultDebugPort;
  return `http://127.0.0.1:${debugPort}`;
}
