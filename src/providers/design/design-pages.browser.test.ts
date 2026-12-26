// Runs the design commands in a headless Chrome, on pages built like Claude's.
// The tests skip when Chrome is not installed.

import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { type Browser, chromium, type Page } from "playwright-core";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import { listChromeExecutablePaths } from "@/browser/chrome-doctor.ts";
import { PlaywrightTab } from "@/browser/playwright-tab.ts";
import type { DesignFormat } from "@/providers/design/action.ts";
import { startDesign } from "@/providers/design/design-page.ts";
import { exportDesign } from "@/providers/design/export-design.ts";
import { listDesigns } from "@/providers/design/list-designs.ts";

const chromePath = listChromeExecutablePaths(
  process.platform,
  process.env,
).find(function isInstalled(candidate) {
  return existsSync(candidate);
});
const hasChrome = chromePath != null;

// A busy GitHub machine can need far longer than a Mac to start Chrome.
const CHROME_START_MILLISECONDS = 60_000;

vi.setConfig({ hookTimeout: 70_000, testTimeout: 30_000 });

const listPage = `
  <nav><a aria-label="Home" href="/new">Home</a></nav>
  <main>
    <button>Design System</button>
    <button><span>x</span><span>Design</span></button>
    <div id="cards"></div>
  </main>
  <script>
    setTimeout(function showCards() {
      document.getElementById('cards').innerHTML =
        '<a aria-label="Landing page" href="/artifact/abc123?org=1">card</a>' +
        '<a aria-label="Old board" href="/artifacts/design?standalone_project=p-9">card</a>';
    }, 1500);
  </script>`;

// Share opens a dialog. Its later buttons are hidden until their step opens.
function buildDesignPage(pageChoice: string): string {
  return `
  <button aria-label="Share, private" style="visibility: hidden" onclick="show('dialog')">Share</button>
  <div id="dialog" role="dialog" hidden>
    <button>Copy private link</button>
    <button onclick="show('formats')">Export</button>
    <div id="formats" hidden>
      <button onclick="save('page.html')">HTML</button>
      <button onclick="${pageChoice}">PDF</button>
      <button onclick="show('more')">More formats</button>
    </div>
    <div id="pages" hidden>
      <button onclick="save('this-page.pdf')">This page</button>
      <button onclick="save('all-pages.pdf')">All pages</button>
    </div>
    <div id="more" hidden><button onclick="save('design.zip')">ZIP</button></div>
  </div>
  <script>
    function show(id) { document.getElementById(id).hidden = false; }
    function save(name) {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob(['saved ' + name]));
      link.download = name;
      link.click();
    }
  </script>`;
}

// Chrome writes its debugging port into this file once it is ready.
async function waitForDebugAddress(profileFolder: string): Promise<string> {
  const portFile = join(profileFolder, "DevToolsActivePort");
  const deadline = Date.now() + CHROME_START_MILLISECONDS;

  while (Date.now() < deadline) {
    if (existsSync(portFile)) {
      const portLines = await readFile(portFile, "utf8");
      const [debugPort = ""] = portLines.split("\n");

      if (debugPort.length > 0) {
        return `http://127.0.0.1:${debugPort}`;
      }
    }

    await setTimeout(100);
  }

  throw new Error("Chrome did not open its debugging port.");
}

describe.skipIf(hasChrome == false)("designs in Chrome", () => {
  let browser: Browser;
  let chrome: ChildProcess;
  let profileFolder: string;
  let page: Page;
  let directory: string;

  beforeAll(async () => {
    if (chromePath == null) {
      throw new Error("Chrome is not installed.");
    }

    // Attach the way the bridge does, so a download behaves the same here.
    profileFolder = await mkdtemp(join(tmpdir(), "bridge-design-profile-"));
    chrome = spawn(chromePath, [
      "--headless=new",
      "--remote-debugging-port=0",
      "--no-first-run",
      `--user-data-dir=${profileFolder}`,
      "about:blank",
    ]);

    const endpoint = await waitForDebugAddress(profileFolder);

    browser = await chromium.connectOverCDP(endpoint, { noDefaults: true });
  });

  afterAll(async () => {
    const chromeExit = once(chrome, "exit");

    chrome.kill();
    await chromeExit;
    await rm(profileFolder, { recursive: true, force: true, maxRetries: 5 });
  });

  beforeEach(async () => {
    const [profile] = browser.contexts();

    if (profile == null) {
      throw new Error("Chrome has no open profile.");
    }

    page = await profile.newPage();
    directory = await mkdtemp(join(tmpdir(), "bridge-design-"));
  });

  afterEach(async () => {
    await page.close();
    await rm(directory, { recursive: true });
  });

  async function showPage(html: string): Promise<PlaywrightTab> {
    await page.route("**/*", async (route) => {
      await route.fulfill({ contentType: "text/html", body: html });
    });
    await page.goto("https://claude.ai/artifacts/design");

    return new PlaywrightTab(page);
  }

  async function exportAs(
    format: DesignFormat,
    pageChoice: string,
  ): Promise<string> {
    const tab = await showPage(buildDesignPage(pageChoice));

    return await exportDesign(tab, {
      name: "export",
      designId: "abc123",
      format,
      directory,
    });
  }

  test("the list waits for late designs, and marks a project that was not moved", async () => {
    const tab = await showPage(listPage);

    expect(await listDesigns(tab)).toEqual([
      {
        id: "abc123",
        title: "Landing page",
        url: "https://claude.ai/artifact/abc123",
      },
      {
        id: "p-9",
        title: "Old board (old project: move it to Claude first)",
        url: "https://claude.ai/artifacts/design?standalone_project=p-9",
      },
    ]);
  });

  test("a new design starts from the Design button, not Design System", async () => {
    const tab = await showPage(`
      <button onclick="history.pushState({}, '', '/chat/wrong')">Design System</button>
      <button onclick="history.pushState({}, '', '/chat/chat-1?artifact=d-1')">
        <span>x</span><span>Design</span>
      </button>`);

    await startDesign(tab);

    expect(tab.url()).toBe("https://claude.ai/chat/chat-1?artifact=d-1");
  });

  test("a zip is found behind More formats and saved under its own name", async () => {
    const savedPath = await exportAs("zip", "");

    expect(savedPath).toBe(join(directory, "design.zip"));
    expect(await readFile(savedPath, "utf8")).toBe("saved design.zip");
    expect(await readdir(directory)).toEqual(["design.zip"]);
  });

  test("a design with several pages is saved with all of them", async () => {
    const savedPath = await exportAs("pdf", "show('pages')");

    expect(savedPath).toBe(join(directory, "all-pages.pdf"));
  });

  test("a design with one page is saved without a question", async () => {
    const savedPath = await exportAs("pdf", "save('one.pdf')");

    expect(savedPath).toBe(join(directory, "one.pdf"));
  });

  test("an export never replaces a file that is already there", async () => {
    await writeFile(join(directory, "page.html"), "mine");

    const savedPath = await exportAs("html", "");

    expect(savedPath).toBe(join(directory, "page-2.html"));
    expect(await readFile(join(directory, "page.html"), "utf8")).toBe("mine");
  });
});
