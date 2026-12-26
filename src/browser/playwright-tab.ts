// Defines a Chrome tab and wraps one Playwright page as that tab.
// The rest of the bridge uses this tab and never talks to Playwright directly.

import type { Locator, Page, WebSocket } from "playwright-core";
import { isBridgeChromeShown } from "./bridge-chrome.ts";
import { saveNextDownload } from "./save-download.ts";

// One frame the page received on a websocket. Playwright gives a string for a
// text frame and a Buffer for a binary one.
export type WebSocketFrame = string | Buffer;

export type StopListening = () => void;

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
  chooseFiles?(
    clickSelectors: readonly string[],
    paths: readonly string[],
  ): Promise<boolean>;
  // Brings the tab to the front, so a click on it is not held back.
  bringToFront?(): Promise<void>;
  // Hears every frame the page receives on a wss websocket of this host, also
  // on sockets the page opens later. Call it before the page opens its sockets.
  // The returned function stops the listening.
  onWebSocketFrame?(
    socketHost: string,
    listener: (frame: WebSocketFrame) => void,
  ): StopListening;
  // Runs startDownload, then saves the file Chrome downloads into the folder.
  saveDownload?(
    directory: string,
    startDownload: () => Promise<void>,
  ): Promise<string>;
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

    if (isComposerMissing) {
      return false;
    }

    await locator.fill(prompt);
    this.filledComposer = locator;

    return true;
  }

  async clickFirst(selectors: readonly string[]): Promise<boolean> {
    const locator = await this.findFirstUsable(selectors);
    const isButtonMissing = locator == null;

    if (isButtonMissing) {
      return false;
    }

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

      if (didClick) {
        return true;
      }
    }

    return await this.clickVisible(
      this.page.getByText(label, { exact: false }),
    );
  }

  async hover(selector: string): Promise<boolean> {
    const locator = this.page.locator(selector).first();
    const matchingCount = await locator.count();

    if (matchingCount == 0) {
      return false;
    }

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

    if (matchingCount == 0) {
      return false;
    }

    await locator.setInputFiles([...paths]);

    return true;
  }

  async chooseFiles(
    clickSelectors: readonly string[],
    paths: readonly string[],
  ): Promise<boolean> {
    const attachButton = await this.findFirstUsable(clickSelectors);
    const isAttachButtonMissing = attachButton == null;

    if (isAttachButtonMissing) {
      return false;
    }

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

      if (matchingCount == 0) {
        continue;
      }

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

    // biome-ignore lint/plugin: null is an argument the page can receive
    if (argument === undefined) {
      return await evaluate(browserFunction);
    }

    return await evaluate(browserFunction, argument);
  }

  // A hidden bridge Chrome stays hidden; raising it would take the user's focus.
  async bringToFront(): Promise<void> {
    if (isBridgeChromeShown() == false) {
      return;
    }

    await this.page.bringToFront();
  }

  // Playwright's page fires "websocket" for each socket, and each socket fires
  // "framereceived" for each frame. See https://playwright.dev/docs/api/class-websocket
  onWebSocketFrame(
    socketHost: string,
    listener: (frame: WebSocketFrame) => void,
  ): StopListening {
    const page = this.page;
    const listenedSockets = new Map<
      WebSocket,
      (frame: { payload: WebSocketFrame }) => void
    >();
    let hasStopped = false;

    function listenToSocket(socket: WebSocket): void {
      const isWantedSocket = isSecureSocketOfHost(socket.url(), socketHost);

      if (isWantedSocket == false) {
        return;
      }

      function passFrame(frame: { payload: WebSocketFrame }): void {
        if (hasStopped) {
          return;
        }

        listener(frame.payload);
      }

      listenedSockets.set(socket, passFrame);
      socket.on("framereceived", passFrame);
      socket.once("close", function forgetClosedSocket() {
        listenedSockets.delete(socket);
      });
    }

    page.on("websocket", listenToSocket);

    return function stopListening(): void {
      hasStopped = true;
      page.off("websocket", listenToSocket);

      for (const [socket, passFrame] of listenedSockets) {
        socket.off("framereceived", passFrame);
      }

      listenedSockets.clear();
    };
  }

  async saveDownload(
    directory: string,
    startDownload: () => Promise<void>,
  ): Promise<string> {
    const browser = this.page.context().browser();

    if (browser == null) {
      throw new Error("This Chrome connection cannot save a download.");
    }

    const chromeSession = await browser.newBrowserCDPSession();

    try {
      return await saveNextDownload(chromeSession, directory, startDownload);
    } finally {
      await chromeSession.detach();
    }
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

      if (isVisible == false) {
        continue;
      }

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

        if (isVisible) {
          return candidate;
        }
      }
    }

    return undefined;
  }
}

// The address is read as an address, so a name that only contains the host,
// such as "ws.chatgpt.com.example.net", is never taken for it.
export function isSecureSocketOfHost(
  socketUrl: string,
  socketHost: string,
): boolean {
  const canReadUrl = URL.canParse(socketUrl);

  if (canReadUrl == false) {
    return false;
  }

  const parsedUrl = new URL(socketUrl);
  const isSecureSocket = parsedUrl.protocol == "wss:";

  return isSecureSocket && parsedUrl.hostname == socketHost;
}

// Playwright throws this when the page navigates during an evaluate call.
// The page is still there, so the caller reads it again on the next poll.
export function isNavigationError(error: unknown): boolean {
  if (error instanceof Error == false) {
    return false;
  }

  return error.message.includes("Execution context was destroyed");
}
