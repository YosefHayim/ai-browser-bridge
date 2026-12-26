import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { createIdleTab } from "../../browser/idle-tab.ts";
import { attachAskFile, clearComposerFiles } from "./attach-file.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("attachAskFile", () => {
  test("sets the file on the page input", async () => {
    const directory = await mkdtemp(join(tmpdir(), "bridge-file-"));
    const filePath = join(directory, "paper.txt");
    const attached: string[] = [];

    await writeFile(filePath, "paper\n");
    await attachAskFile(
      createIdleTab({
        setInputFiles: collectAttachedFiles(attached),
        async evaluate() {
          return "shown" as never;
        },
      }),
      [filePath],
    );

    expect(attached).toEqual([filePath]);
  });

  test("opens the plus menu when the file input is missing", async () => {
    const directory = await mkdtemp(join(tmpdir(), "bridge-file-"));
    const filePath = join(directory, "paper.txt");
    const labels: string[] = [];
    let attempts = 0;

    await writeFile(filePath, "paper\n");
    await attachAskFile(
      createIdleTab({
        async clickFirst() {
          return true;
        },
        async clickText(label) {
          labels.push(label);
          return true;
        },
        async setInputFiles(_selector, paths) {
          attempts += 1;

          if (attempts == 1) {
            return false;
          }

          return paths[0] == filePath;
        },
        async evaluate() {
          return "shown" as never;
        },
      }),
      [filePath],
    );

    expect(labels).toEqual(["Add photos & files"]);
    expect(attempts).toBe(2);
  });

  test("refuses a file that is not on this computer", async () => {
    const attached: string[] = [];

    await expect(
      attachAskFile(
        createIdleTab({
          setInputFiles: collectAttachedFiles(attached),
        }),
        [join(tmpdir(), "missing-bridge-file.txt")],
      ),
    ).rejects.toThrow("ChatGPT file was not found");
    expect(attached).toEqual([]);
  });

  test("attaches two files in order", async () => {
    const directory = await mkdtemp(join(tmpdir(), "bridge-files-"));
    const firstPath = join(directory, "paper.txt");
    const secondPath = join(directory, "notes.txt");
    const attached: string[][] = [];

    await writeFile(firstPath, "paper\n");
    await writeFile(secondPath, "notes\n");
    await attachAskFile(
      createIdleTab({
        async setInputFiles(_selector, paths) {
          attached.push([...paths]);

          return true;
        },
        async evaluate() {
          return "shown" as never;
        },
      }),
      [firstPath, secondPath],
    );

    expect(attached).toEqual([[firstPath], [secondPath]]);
  });

  test("accepts an image that ChatGPT shows as a new tile under another name", async () => {
    const filePath = await writePictureFile("page.png");
    const composer = stubComposerPage("");

    await attachAskFile(createComposerTab(composer), [filePath]);

    expect(composer.tileCount).toBe(1);
  });

  test("waits for a tile that paints a moment late and attaches once", async () => {
    const filePath = await writePictureFile("page.png");
    const composer = stubComposerPage("");
    let attachCount = 0;
    let checkCount = 0;
    const page = createIdleTab({
      async setInputFiles() {
        attachCount += 1;

        return true;
      },
      async evaluate(browserFunction, argument) {
        checkCount += 1;

        // The tile shows on the fourth look after the file is set.
        if (checkCount == 4) {
          composer.tileCount = 1;
        }

        return browserFunction(argument as never) as never;
      },
    });

    await attachAskFile(page, [filePath]);

    expect(attachCount).toBe(1);
  });

  test("does not count a file name an earlier message shows while tiles exist", async () => {
    const filePath = await writePictureFile("page.png");
    const composer = stubComposerPage("You sent page.png earlier");

    composer.tileCount = 1;
    composer.addsTileOnAttach = false;

    await expect(
      attachAskFile(createComposerTab(composer), [filePath]),
    ).rejects.toThrow("ChatGPT did not show the attached file.");
  });

  test("refuses a file when no new tile and no file name appear", async () => {
    const filePath = await writePictureFile("page.png");
    const composer = stubComposerPage("");

    composer.addsTileOnAttach = false;

    await expect(
      attachAskFile(createComposerTab(composer), [filePath]),
    ).rejects.toThrow("ChatGPT did not show the attached file.");
  });
});

interface ComposerPage {
  tileCount: number;
  addsTileOnAttach: boolean;
}

async function writePictureFile(fileName: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "bridge-picture-"));
  const filePath = join(directory, fileName);

  await writeFile(filePath, "picture\n");

  return filePath;
}

// Stands in for the page document, so the real page checks run in this test.
function stubComposerPage(shownWords: string): ComposerPage {
  const composer: ComposerPage = { tileCount: 0, addsTileOnAttach: true };

  vi.stubGlobal("document", {
    body: { innerText: shownWords },
    querySelectorAll(selector: string) {
      const isTileQuery = selector.includes("group/composer-attachment");

      if (isTileQuery) {
        return { length: composer.tileCount };
      }

      return [];
    },
  });

  return composer;
}

function createComposerTab(composer: ComposerPage): ChromeTab {
  return createIdleTab({
    async setInputFiles() {
      if (composer.addsTileOnAttach) {
        composer.tileCount += 1;
      }

      return true;
    },
    async evaluate(browserFunction, argument) {
      return browserFunction(argument as never) as never;
    },
  });
}

describe("clearComposerFiles", () => {
  test("hovers a tile and clicks remove until the tile is gone", async () => {
    let remaining = 1;
    const hovered: string[] = [];
    const clicked: string[][] = [];
    const removed = await clearComposerFiles(
      createIdleTab({
        async evaluate(browserFunction) {
          if (browserFunction.name == "countComposerAttachments") {
            return remaining as never;
          }

          return "shown" as never;
        },
        async hover(selector) {
          hovered.push(selector);

          return true;
        },
        async clickFirst(selectors) {
          clicked.push([...selectors]);
          remaining = 0;

          return true;
        },
      }),
    );

    expect(removed).toBe(1);
    expect(hovered).toEqual(['form [class~="group/composer-attachment"]']);
    expect(clicked).toEqual([['form button[aria-label^="Remove "]']]);
  });
});

function collectAttachedFiles(attached: string[]): ChromeTab["setInputFiles"] {
  return async (_selector, paths) => {
    const filePath = paths[0];

    if (filePath != null) {
      attached.push(filePath);
    }

    return true;
  };
}
