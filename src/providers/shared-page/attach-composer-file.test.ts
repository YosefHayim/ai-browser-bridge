import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import { attachComposerFile } from "./attach-composer-file.ts";

describe("attachComposerFile", () => {
  test("rejects a file that is not on disk", async () => {
    const page = createIdleTab();

    await expect(
      attachComposerFile(page, ["/tmp/missing-bridge-file.txt"], "Claude"),
    ).rejects.toThrow("Claude file was not found");
  });

  test("rejects a page with no file input", async () => {
    const filePath = join("/tmp", "bridge-harbor.txt");

    await writeFile(filePath, "harbor\n");

    const page = createIdleTab({
      async setInputFiles() {
        return false;
      },
    });

    await expect(
      attachComposerFile(page, [filePath], "Gemini"),
    ).rejects.toThrow("Gemini file input was not found.");
  });

  test("accepts a file once the page shows its name", async () => {
    const filePath = join("/tmp", "bridge-harbor.txt");

    await writeFile(filePath, "harbor\n");

    const page = createIdleTab({
      async setInputFiles() {
        return true;
      },
      async evaluate() {
        return "shown" as never;
      },
    });

    await expect(
      attachComposerFile(page, [filePath], "DeepSeek"),
    ).resolves.toBeUndefined();
  });

  test("waits until the page shows the file name", async () => {
    const filePath = join("/tmp", "bridge-harbor.txt");

    await writeFile(filePath, "harbor\n");

    let reads = 0;
    const page = createIdleTab({
      async setInputFiles() {
        return true;
      },
      async evaluate() {
        reads += 1;

        if (reads == 1) {
          return "missing" as never;
        }

        return "shown" as never;
      },
    });

    await expect(
      attachComposerFile(page, [filePath], "Gemini"),
    ).resolves.toBeUndefined();
  });

  test("rejects a file the page says is too small", async () => {
    const filePath = join("/tmp", "bridge-harbor.txt");

    await writeFile(filePath, "harbor\n");

    const page = createIdleTab({
      async setInputFiles() {
        return true;
      },
      async evaluate() {
        return "too-small" as never;
      },
    });

    await expect(
      attachComposerFile(page, [filePath], "Perplexity"),
    ).rejects.toThrow("Perplexity rejected the file because it is too small.");
  });

  test("attaches two files in order", async () => {
    const directory = await mkdtemp(join(tmpdir(), "bridge-files-"));
    const firstPath = join(directory, "harbor.txt");
    const secondPath = join(directory, "notes.txt");
    const attached: string[][] = [];

    await writeFile(firstPath, "harbor\n");
    await writeFile(secondPath, "notes\n");

    const page = createIdleTab({
      async setInputFiles(_selector, paths) {
        attached.push([...paths]);

        return true;
      },
      async evaluate() {
        return "shown" as never;
      },
    });

    await attachComposerFile(page, [firstPath, secondPath], "Claude");

    expect(attached).toEqual([[firstPath], [secondPath]]);
  });
});
