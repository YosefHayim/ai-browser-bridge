import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { createIdleTab } from "../../browser/idle-tab.ts";
import { attachAskFile, clearComposerFiles } from "./attach-file.ts";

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

          if (attempts == 1) return false;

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
});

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

    if (filePath != null) attached.push(filePath);

    return true;
  };
}
