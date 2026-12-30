// Runs the Flow clip and project commands in a headless Chrome, on a page built
// like a Flow project. The tests skip when Chrome is not installed.

import { existsSync } from "node:fs";
import { type Browser, chromium, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { listChromeExecutablePaths } from "@/browser/chrome-doctor.ts";
import { PlaywrightTab } from "@/browser/playwright-tab.ts";
import { flow } from "./flow.ts";

const chromePath = listChromeExecutablePaths(
  process.platform,
  process.env,
).find(function isInstalled(candidate) {
  return existsSync(candidate);
});
const hasChrome = chromePath != null;

vi.setConfig({ hookTimeout: 70_000, testTimeout: 40_000 });

const videoStyle = "display: block; width: 90px; height: 60px";

// "clip-1" is only the beginning of the first clip's id.
const projectPage = `
  <div role="dialog" id="tips"><button onclick="note('Done')">Done</button></div>
  <section id="library">
    <div id="tile-clip-12"><div><div><div><div><div>
      <video style="${videoStyle}" src="/media?name=clip-12"></video>
      <button aria-label="More options" onclick="note('menu of clip-12')">m</button>
    </div></div></div></div></div></div>
    <div id="tile-clip-3"><div><div><div><div><div>
      <video style="${videoStyle}" src="/media?name=clip-3"></video>
      <button aria-label="More options" onclick="note('menu of clip-3')">m</button>
    </div></div></div></div></div></div>
  </section>
  <button aria-label="More options for the project" onclick="note('menu of the project')">p</button>
  <button>Rename</button>
  <input aria-label="Editable text">
  <button onclick="document.getElementById('confirm').hidden = false">Move to trash</button>
  <div role="dialog" id="confirm" hidden><button onclick="confirmDelete()">Delete</button></div>
  <script>
    const notes = [];
    function note(words) { notes.push(words); }
    function confirmDelete() {
      note('Delete');
      document.getElementById('confirm').hidden = true;
      if (location.search == '?redraw') {
        document.getElementById('library').innerHTML = '';
        return;
      }
      document.getElementById('tile-clip-12').remove();
    }
  </script>`;

describe.skipIf(hasChrome == false)("Flow controls", () => {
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

  async function openProject(search: string): Promise<Page> {
    const page = await browser.newPage();

    // Every address shows the test page, so no real site is ever opened.
    await page.route("**/*", async function showProject(route) {
      await route.fulfill({ contentType: "text/html", body: projectPage });
    });
    await page.goto(`https://flow.google.com/project/one${search}`);

    return page;
  }

  test("a part of a clip id touches no clip", async () => {
    const page = await openProject("");
    const tab = new PlaywrightTab(page);

    await expect(flow.deleteClip(tab, "clip-1")).rejects.toThrow(
      "Flow clip not found: clip-1",
    );
    await expect(flow.renameClip(tab, "clip-1", "Harbor")).rejects.toThrow(
      "Flow clip not found: clip-1",
    );
    expect(await page.evaluate("notes")).toEqual([]);
  });

  test("a clip is deleted without touching a window that was open before", async () => {
    const page = await openProject("");

    await flow.deleteClip(new PlaywrightTab(page), "clip-12");

    expect(await page.evaluate("notes")).toEqual(["menu of clip-12", "Delete"]);
  });

  test("a library that lost every clip does not prove the delete", async () => {
    const page = await openProject("?redraw");

    await expect(
      flow.deleteClip(new PlaywrightTab(page), "clip-12"),
    ).rejects.toThrow(
      "Flow did not confirm that the clip clip-12 was deleted.",
    );
  });

  test("a project rename opens the menu of the project, not of a clip", async () => {
    const page = await openProject("");

    await flow.renameProject(new PlaywrightTab(page), "Harbor");

    expect(await page.evaluate("notes")).toEqual(["menu of the project"]);
  });
});
