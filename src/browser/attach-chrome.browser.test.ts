// Opens tabs for several sites at once, the way "bridge ask-many" does. The
// test in a real headless Chrome skips when Chrome is not installed.

import { spawn } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { type Browser, chromium } from "playwright-core";
import { afterEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { PlaywrightChromeController } from "./attach-chrome.ts";
import { listChromeExecutablePaths } from "./chrome-doctor.ts";

const chromePath = listChromeExecutablePaths(
  process.platform,
  process.env,
).find(function isInstalled(candidate) {
  return existsSync(candidate);
});

// Chrome writes the port it chose into its profile folder.
async function waitForDebugAddress(profileFolder: string): Promise<string> {
  const portFile = join(profileFolder, "DevToolsActivePort");
  const deadline = Date.now() + 30_000;

  while (Date.now() < deadline) {
    if (existsSync(portFile)) {
      const [debugPort = ""] = (await readFile(portFile, "utf8")).split("\n");

      if (debugPort.length > 0) {
        return `http://127.0.0.1:${debugPort}`;
      }
    }

    await pause(100);
  }

  throw new Error("Chrome did not open its debugging port.");
}

async function openTestChrome(): Promise<PlaywrightChromeController> {
  if (chromePath == null) {
    throw new Error("Chrome is not installed.");
  }

  const profileFolder = await mkdtemp(join(tmpdir(), "bridge-tabs-profile-"));
  const chrome = spawn(chromePath, [
    "--headless=new",
    "--remote-debugging-port=0",
    "--no-first-run",
    `--user-data-dir=${profileFolder}`,
    "about:blank",
  ]);

  const chromeExit = once(chrome, "exit");
  let chromeWords = "";

  chrome.stderr.on("data", function keepWords(words) {
    chromeWords += words;
  });

  onTestFinished(async function closeTestChrome() {
    chrome.kill();
    await chromeExit;
    await rm(profileFolder, { recursive: true, force: true, maxRetries: 5 });
  });

  const earlyExit = chromeExit.then(function reportEarlyExit([exitCode]) {
    throw new Error(`Chrome quit with code ${exitCode}: ${chromeWords}`);
  });
  const endpoint = await Promise.race([
    waitForDebugAddress(profileFolder),
    earlyExit,
  ]);

  return await PlaywrightChromeController.connect({ cdpUrl: endpoint });
}

// A site takes a moment to answer, so openings that start together overlap.
async function startSlowSite(): Promise<number> {
  const siteServer = createServer(async function answerSlowly(_visit, page) {
    await pause(200);
    page.end("<title>A chat site</title>");
  });

  onTestFinished(function closeSite() {
    siteServer.closeAllConnections();
    siteServer.close();
  });

  siteServer.listen(0, "127.0.0.1");
  await once(siteServer, "listening");

  const siteAddress = siteServer.address();

  if (siteAddress == null || typeof siteAddress == "string") {
    throw new Error("The test site has no port.");
  }

  return siteAddress.port;
}

// Stands in for a Chrome that refuses its first new tab and opens the next one.
class RefusingChrome extends EventEmitter {
  private hasRefusedTab = false;

  contexts() {
    return [this];
  }

  pages() {
    return [];
  }

  async waitForEvent(): Promise<unknown> {
    const nextTab = once(this, "page");
    const tooLate = pause(50).then(function stopWaiting() {
      throw new Error("No tab opened in time.");
    });
    const [openedTab] = await Promise.race([nextTab, tooLate]);

    return openedTab;
  }

  async newBrowserCDPSession() {
    return this;
  }

  async send(): Promise<void> {
    if (this.hasRefusedTab == false) {
      this.hasRefusedTab = true;
      throw new Error("Chrome refused the tab.");
    }

    this.emit("page", { async goto() {} });
  }

  async detach() {}
}

describe("asks to several sites at once", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test.skipIf(chromePath == null)(
    "every site gets a tab of its own",
    async () => {
      const sitePort = await startSlowSite();
      const controller = await openTestChrome();
      const siteAddresses = ["claude", "gemini", "grok", "deepseek"].map(
        function getSiteAddress(siteName) {
          return `http://${siteName}.localhost:${sitePort}/`;
        },
      );

      const tabs = await Promise.all(
        siteAddresses.map(function openSite(siteAddress) {
          return controller.openPage(siteAddress);
        }),
      );

      const openedAddresses = tabs.map(function getTabAddress(tab) {
        return tab.url();
      });

      expect(openedAddresses).toEqual(siteAddresses);
    },
    60_000,
  );

  test("one site whose tab fails to open does not stop the next site", async () => {
    vi.spyOn(chromium, "connectOverCDP").mockResolvedValue(
      new RefusingChrome() as unknown as Browser,
    );

    const controller = await PlaywrightChromeController.connect({});

    await expect(controller.openPage("https://claude.ai/")).rejects.toThrow(
      "Chrome refused the tab.",
    );

    // Long enough for the refused tab's own wait to end. An error that nobody
    // catches there would stop the background process, and it fails this test.
    await pause(100);

    await controller.openPage("https://gemini.google.com/");
  });
});
