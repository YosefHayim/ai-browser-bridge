// Opens tabs for several sites at once in a headless Chrome, the way
// "bridge ask-many" does. The test skips when Chrome is not installed.

import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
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

    await setTimeout(100);
  }

  throw new Error("Chrome did not open its debugging port.");
}

describe.skipIf(chromePath == null)("asks to several sites at once", () => {
  let controller: PlaywrightChromeController;
  let chrome: ChildProcess;
  let profileFolder: string;
  let siteServer: Server;
  let sitePort = 0;

  beforeAll(async () => {
    if (chromePath == null) {
      throw new Error("Chrome is not installed.");
    }

    // A site takes a moment to answer, so the four openings overlap.
    siteServer = createServer(async function answerSlowly(_visit, page) {
      await setTimeout(200);
      page.end("<title>A chat site</title>");
    });
    siteServer.listen(0, "127.0.0.1");
    await once(siteServer, "listening");

    const siteAddress = siteServer.address();

    if (siteAddress == null || typeof siteAddress == "string") {
      throw new Error("The test site has no port.");
    }

    sitePort = siteAddress.port;
    profileFolder = await mkdtemp(join(tmpdir(), "bridge-tabs-profile-"));
    chrome = spawn(chromePath, [
      "--headless=new",
      "--remote-debugging-port=0",
      "--no-first-run",
      `--user-data-dir=${profileFolder}`,
      "about:blank",
    ]);

    const endpoint = await waitForDebugAddress(profileFolder);

    controller = await PlaywrightChromeController.connect({ cdpUrl: endpoint });
  }, 60_000);

  afterAll(async () => {
    const chromeExit = once(chrome, "exit");

    await controller.disconnect();
    chrome.kill();
    await chromeExit;
    siteServer.closeAllConnections();
    siteServer.close();
    await rm(profileFolder, { recursive: true, force: true, maxRetries: 5 });
  });

  test("every site gets a tab of its own", async () => {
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
  });
});
