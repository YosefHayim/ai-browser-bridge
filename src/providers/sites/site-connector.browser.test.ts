// Adds a connector in a headless Chrome, on pages built like the settings of
// Claude and Grok. The tests skip when Chrome is not installed.

import { existsSync } from "node:fs";
import { type Browser, chromium, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { listChromeExecutablePaths } from "@/browser/chrome-doctor.ts";
import { PlaywrightTab } from "@/browser/playwright-tab.ts";
import { setupClaudeConnector, setupGrokConnector } from "./site-connector.ts";

const chromePath = listChromeExecutablePaths(
  process.platform,
  process.env,
).find(function isInstalled(candidate) {
  return existsSync(candidate);
});
const hasChrome = chromePath != null;

vi.setConfig({ hookTimeout: 70_000, testTimeout: 30_000 });

// "Linear" is a chat title and part of a sentence before it is a connector.
// The confirm window comes a moment after Add.
const claudePage = `
  <nav><a href="/chat/1">Linear</a></nav>
  <main><p>Linear</p></main>
  <button data-testid="user-menu-button">Account</button>
  <button data-testid="user-menu-settings" onclick="show('settings')">Settings</button>
  <div id="settings" role="dialog" hidden>
    <button>Connectors</button>
    <p>Connect tools such as Linear to Claude.</p>
    <ul id="added"></ul>
    <button aria-label="Add connector">+</button>
    <button>Add custom connector</button>
    <input placeholder="Name">
    <input placeholder="Remote MCP server URL">
    <button onclick="setTimeout(function askFirst() { show('confirm'); }, 1200)">Add</button>
    <button aria-label="Close">x</button>
  </div>
  <div id="confirm" role="dialog" hidden>
    <button onclick="document.getElementById('added').innerHTML = '<li><span>Linear</span></li>'">Add anyway</button>
  </div>
  <script>function show(id) { document.getElementById(id).hidden = false; }</script>`;

const grokPage = `
  <nav><a href="/c/1">Linear</a></nav>
  <main>
    <p>Read more about mcp.linear.app and Linear in our guide.</p>
    <ul id="added"></ul>
    <button>New connector</button>
    <button>Custom</button>
    <input placeholder="Name">
    <input placeholder="Server URL">
    <button onclick="sessionStorage.setItem('added', 'mcp.linear.app'); showAdded()">Add</button>
  </main>
  <script>
    function showAdded() {
      const addedRow = document.createElement('li');
      addedRow.textContent = sessionStorage.getItem('added');
      document.getElementById('added').replaceChildren(addedRow);
    }
    showAdded();
  </script>`;

describe.skipIf(hasChrome == false)("site connector", () => {
  let browser: Browser;

  beforeAll(async () => {
    if (chromePath == null) {
      throw new Error("Chrome is not installed.");
    }

    browser = await chromium.launch({ executablePath: chromePath });
  });

  afterAll(async () => {
    await browser.close();
  });

  async function openSite(pageHtml: string): Promise<Page> {
    const page = await browser.newPage();

    // Every address shows the test page, so no real site is ever opened.
    await page.route("**/*", async function showSite(route) {
      await route.fulfill({ contentType: "text/html", body: pageHtml });
    });
    await page.goto("https://site.example/");

    return page;
  }

  test("Claude adds a connector whose name is only mentioned on the page", async () => {
    const page = await openSite(claudePage);

    await setupClaudeConnector(
      new PlaywrightTab(page),
      "Linear",
      "https://mcp.linear.app/sse",
    );

    const addedConnectors = await page.locator("#added").textContent();

    expect(addedConnectors).toBe("Linear");
  });

  test("Grok adds a connector whose address is only mentioned on the page", async () => {
    const page = await openSite(grokPage);

    await setupGrokConnector(
      new PlaywrightTab(page),
      "Linear",
      "https://mcp.linear.app/sse",
    );

    const addedConnectors = await page.locator("#added").textContent();

    expect(addedConnectors).toBe("mcp.linear.app");
  });
});
