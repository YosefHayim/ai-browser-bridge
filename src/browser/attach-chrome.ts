// Attaches to the Chrome you already have open.
// It disconnects without quitting Chrome, using a DevTools URL or a debug port.

import { type Browser, type BrowserContext, chromium } from "playwright-core";
import {
  defaultDebugPort,
  readPublishedBrowserSocket,
} from "./chrome-doctor.ts";
import { type ChromeTab, PlaywrightTab } from "./playwright-tab.ts";

export interface AttachedChrome {
  findOrOpenPage(urlPrefix: string): Promise<ChromeTab>;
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
  private readonly browserContext: BrowserContext;

  private constructor(browser: Browser, browserContext: BrowserContext) {
    this.browser = browser;
    this.browserContext = browserContext;
  }

  static async connect(
    settings: ChromeDebugAddress,
  ): Promise<PlaywrightChromeController> {
    const endpoint = readEndpoint(settings);
    const connectTimeoutMs = settings.connectTimeoutMs ?? 30_000;
    const browser = await chromium.connectOverCDP(endpoint, {
      isLocal: true,
      noDefaults: true,
      timeout: connectTimeoutMs,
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
    for (const page of this.browserContext.pages()) {
      const isMatchingPage = page.url().startsWith(urlPrefix);

      if (isMatchingPage) return new PlaywrightTab(page);
    }

    return await this.openPage(urlPrefix);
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

function readEndpoint(settings: ChromeDebugAddress): string {
  const cdpUrl = settings.cdpUrl;
  const hasCdpUrl = cdpUrl != null;

  if (hasCdpUrl) return cdpUrl;

  const debugPort = settings.debugPort ?? defaultDebugPort;
  // Chrome 144 inspect mode writes this websocket and does not serve /json/version.
  const browserSocket = readPublishedBrowserSocket(debugPort);

  if (browserSocket != null) return browserSocket;

  return `http://127.0.0.1:${debugPort}`;
}
