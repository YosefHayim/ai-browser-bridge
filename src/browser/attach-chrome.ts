// Attaches Playwright to a Chrome debugging endpoint.
// Closing the handle disconnects this process and leaves Chrome running.

import {
  type Browser,
  type BrowserContext,
  chromium,
  type Page,
} from "playwright-core";
import { BRIDGE_DEBUG_PORT, isBridgeChromeShown } from "./bridge-chrome.ts";
import { type ChromeTab, PlaywrightTab } from "./playwright-tab.ts";

export interface AttachedChrome {
  findOrOpenPage(urlPrefix: string): Promise<ChromeTab>;
  findOrOpenMatchingPage(urlPrefix: string): Promise<ChromeTab>;
  // Finds a tab already open on a wanted address, only to read it. It never
  // opens one, never brings it to the front, and never changes which tab later commands use.
  findOpenPage(
    isWantedUrl: (url: string) => boolean,
  ): Promise<ChromeTab | null>;
  // Finds a tab already open on a wanted address and brings it to the front,
  // so clicks on it work. It never opens one, and later commands keep their own tab.
  focusOpenPage(
    isWantedUrl: (url: string) => boolean,
  ): Promise<ChromeTab | null>;
  openPage(url: string): Promise<ChromeTab>;
  // Opens a tab that no later command reuses or closes, so a reply can keep
  // going there after the command that started it has ended.
  openSeparatePage(url: string): Promise<ChromeTab>;
  onDisconnected(listener: () => void): void;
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
  // One bridge tab per site, so a new tab for one site keeps another site's tab open.
  private readonly bridgePages = new Map<string, Page>();
  private lastTabOpening: Promise<unknown> = Promise.resolve();

  private constructor(browser: Browser, signedInProfile: BrowserContext) {
    this.browser = browser;
    this.signedInProfile = signedInProfile;
  }

  static async connect(
    settings: ChromeDebugAddress,
  ): Promise<PlaywrightChromeController> {
    const endpoint = chooseEndpoint(settings);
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
    let home: Page | undefined;

    for (const page of this.signedInProfile.pages()) {
      if (isHomeAddress(page.url(), urlPrefix)) {
        home = page;
      }
    }

    if (home == null) {
      return await this.openPage(urlPrefix);
    }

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

      if (isMatchingPage == false) {
        continue;
      }

      this.lastPage = page;

      return await bringTabToFront(page);
    }

    return await this.openPage(urlPrefix);
  }

  async findOpenPage(
    isWantedUrl: (url: string) => boolean,
  ): Promise<ChromeTab | null> {
    for (const page of this.signedInProfile.pages()) {
      if (isWantedUrl(page.url()) == false) {
        continue;
      }

      return new PlaywrightTab(page);
    }

    return null;
  }

  // lastPage stays as it was: a conversation address starts with the home
  // address, so keeping this tab would send the next ask into this chat.
  async focusOpenPage(
    isWantedUrl: (url: string) => boolean,
  ): Promise<ChromeTab | null> {
    for (const page of this.signedInProfile.pages()) {
      if (isWantedUrl(page.url()) == false) {
        continue;
      }

      return await bringTabToFront(page);
    }

    return null;
  }

  async openPage(url: string): Promise<ChromeTab> {
    const site = new URL(url).origin;
    const previous = this.bridgePages.get(site);

    const page = await this.takeIdleHomeTab(url);
    const isPreviousStillOpen =
      previous != null && previous != page && previous.isClosed() == false;

    if (isPreviousStillOpen) {
      await previous.close();
    }

    await page.goto(url, { waitUntil: "domcontentloaded" });
    // The next command reads the tab this bridge opened, not an older chat.
    this.bridgePages.set(site, page);
    this.lastPage = page;

    return new PlaywrightTab(page);
  }

  async openSeparatePage(url: string): Promise<ChromeTab> {
    const page = await this.takeIdleHomeTab(url);

    // A separate tab belongs to its own ask, so no later command reuses or closes it.
    this.forgetBridgeTab(page);

    await page.goto(url, { waitUntil: "domcontentloaded" });

    return new PlaywrightTab(page);
  }

  private forgetBridgeTab(page: Page): void {
    if (this.lastPage == page) {
      this.lastPage = undefined;
    }

    for (const [site, bridgePage] of this.bridgePages) {
      if (bridgePage == page) {
        this.bridgePages.delete(site);
      }
    }
  }

  // A tab still on the site's home page holds no chat, so a new ask reuses it
  // instead of opening one more window. Extra idle home tabs close.
  private async takeIdleHomeTab(homeUrl: string): Promise<Page> {
    const idleHomeTabs = this.signedInProfile
      .pages()
      .filter(function isIdleHomeTab(page) {
        return isHomeAddress(page.url(), homeUrl);
      });
    const [reusedTab, ...extraTabs] = idleHomeTabs;

    for (const extraTab of extraTabs) {
      await extraTab.close();
    }

    if (reusedTab != null) {
      return reusedTab;
    }

    return await this.openTabInTurn();
  }

  // Chrome tells that a tab opened, but not for which ask. When several asks
  // open tabs at once, each one waits for the tab before it, so no two asks
  // take the same tab.
  private async openTabInTurn(): Promise<Page> {
    const tabOpening = openTabAfter(this.lastTabOpening, {
      browser: this.browser,
      signedInProfile: this.signedInProfile,
    });

    this.lastTabOpening = tabOpening;

    return await tabOpening;
  }

  onDisconnected(listener: () => void): void {
    this.browser.on("disconnected", listener);
  }

  async disconnect(): Promise<void> {
    // For an attached CDP browser, close() disconnects this handle; it does not quit Chrome.
    await this.browser.close();
  }
}

interface OpenChrome {
  browser: Browser;
  signedInProfile: BrowserContext;
}

async function openTabAfter(
  previousOpening: Promise<unknown>,
  openChrome: OpenChrome,
): Promise<Page> {
  // A tab that failed to open belongs to another ask, so this one still opens.
  await Promise.allSettled([previousOpening]);

  return await openTab(openChrome);
}

// A plain new tab makes Chrome the front app on macOS. A background window
// does not, and its only tab stays the shown one, so the site keeps replying.
async function openTab({
  browser,
  signedInProfile,
}: OpenChrome): Promise<Page> {
  if (isBridgeChromeShown()) {
    return await signedInProfile.newPage();
  }

  const browserSession = await browser.newBrowserCDPSession();

  // Waiting for both together also ends the wait for a Chrome that never
  // answers, so the asks behind this one can go on.
  const [openedPage] = await Promise.all([
    signedInProfile.waitForEvent("page"),
    browserSession.send("Target.createTarget", {
      url: "about:blank",
      newWindow: true,
      background: true,
    }),
  ]);

  await browserSession.detach();

  return openedPage;
}

function isHomeAddress(tabUrl: string, homeUrl: string): boolean {
  return tabUrl == homeUrl || tabUrl.startsWith(`${homeUrl}?`);
}

async function bringTabToFront(page: Page): Promise<ChromeTab> {
  // Chrome pauses animation frames in a background tab, and Playwright waits
  // for them before every click, so a reused tab must be the shown one.
  // Bringing it forward also raises Chrome over the user's work, so only a
  // shown bridge Chrome does it; a hidden one keeps frames running by flags.
  if (isBridgeChromeShown()) {
    await page.bringToFront();
  }

  return new PlaywrightTab(page);
}

function chooseEndpoint(settings: ChromeDebugAddress): string {
  const cdpUrl = settings.cdpUrl;

  if (cdpUrl != null) {
    return cdpUrl;
  }

  const debugPort = settings.debugPort ?? BRIDGE_DEBUG_PORT;
  // An HTTP debugging port does not show Chrome's Allow dialog.
  // The inspect websocket does, so this path never uses it.

  return `http://127.0.0.1:${debugPort}`;
}
