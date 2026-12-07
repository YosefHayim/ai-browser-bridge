// Attaches Playwright to a Chrome debugging endpoint.
// Closing the handle disconnects this process and leaves Chrome running.

import {
  type Browser,
  type BrowserContext,
  chromium,
  type Page,
} from "playwright-core";
import { BRIDGE_DEBUG_PORT } from "./bridge-chrome.ts";
import { type ChromeTab, PlaywrightTab } from "./playwright-tab.ts";

export interface AttachedChrome {
  findOrOpenPage(urlPrefix: string): Promise<ChromeTab>;
  findOrOpenMatchingPage(urlPrefix: string): Promise<ChromeTab>;
  openPage(url: string): Promise<ChromeTab>;
  disconnect(): Promise<void>;
}

export interface ChromeDebugAddress {
  cdpUrl?: string;
  debugPort?: number;
  connectTimeoutMs?: number;
}

export class PlaywrightChromeController implements AttachedChrome {
  private readonly browser: Browser;
  private readonly signedInProfile: BrowserContext;
  private lastPage: Page | undefined;
  private bridgePage: Page | undefined;

  private constructor(browser: Browser, signedInProfile: BrowserContext) {
    this.browser = browser;
    this.signedInProfile = signedInProfile;
  }

  static async connect(
    settings: ChromeDebugAddress,
  ): Promise<PlaywrightChromeController> {
    const endpoint = pickEndpoint(settings);
    const connectTimeoutMs = settings.connectTimeoutMs ?? 30_000;
    const browser = await chromium.connectOverCDP(endpoint, {
      isLocal: true,
      noDefaults: true,
      timeout: connectTimeoutMs,
    });
    // Chrome's first CDP context is the signed-in default profile context.
    const signedInProfile = browser.contexts()[0];
    const isSignedInProfileMissing = signedInProfile == null;

    if (isSignedInProfileMissing) {
      await browser.close();
      throw new Error("Chrome exposed no default browser context");
    }

    return new PlaywrightChromeController(browser, signedInProfile);
  }

  async findOrOpenPage(urlPrefix: string): Promise<ChromeTab> {
    const current = this.lastPage;

    if (current != null && current.isClosed() == false) {
      if (current.url().startsWith(urlPrefix)) {
        return await bringTabToFront(current);
      }
    }

    // The home tab is the composer. An older conversation tab stays as the user left it.
    var home: Page | undefined;

    for (const page of this.signedInProfile.pages()) {
      const url = page.url();
      const isHome = url == urlPrefix || url.startsWith(`${urlPrefix}?`);

      if (isHome) home = page;
    }

    if (home == null) return await this.openPage(urlPrefix);

    this.lastPage = home;

    return await bringTabToFront(home);
  }

  async findOrOpenMatchingPage(urlPrefix: string): Promise<ChromeTab> {
    const current = this.lastPage;

    if (current != null && current.isClosed() == false) {
      if (current.url().startsWith(urlPrefix)) {
        return await bringTabToFront(current);
      }
    }

    for (const page of this.signedInProfile.pages()) {
      const isMatchingPage = page.url().startsWith(urlPrefix);

      if (isMatchingPage == false) continue;

      this.lastPage = page;

      return await bringTabToFront(page);
    }

    return await this.openPage(urlPrefix);
  }

  async openPage(url: string): Promise<ChromeTab> {
    const previous = this.bridgePage;

    if (previous != null && previous.isClosed() == false) {
      await previous.close();
    }

    const page = await this.signedInProfile.newPage();

    await page.goto(url, { waitUntil: "domcontentloaded" });
    // The next command reads the tab this bridge opened, not an older chat.
    this.bridgePage = page;
    this.lastPage = page;

    return new PlaywrightTab(page);
  }

  async disconnect(): Promise<void> {
    // For an attached CDP browser, close() disconnects this handle; it does not quit Chrome.
    await this.browser.close();
  }
}

async function bringTabToFront(page: Page): Promise<ChromeTab> {
  // Chrome pauses animation frames in a background tab, and Playwright waits
  // for them before every click, so a reused tab must be the shown one.
  await page.bringToFront();

  return new PlaywrightTab(page);
}

function pickEndpoint(settings: ChromeDebugAddress): string {
  const cdpUrl = settings.cdpUrl;

  if (cdpUrl != null) return cdpUrl;

  const debugPort = settings.debugPort ?? BRIDGE_DEBUG_PORT;
  // An HTTP debugging port does not show Chrome's Allow dialog.
  // The inspect websocket does, so this path never uses it.

  return `http://127.0.0.1:${debugPort}`;
}
