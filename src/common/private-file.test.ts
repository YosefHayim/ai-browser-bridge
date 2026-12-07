import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { writePrivateFile } from "./private-file.ts";

let testFolder: string | null = null;

afterEach(async () => {
  if (testFolder != null) {
    await rm(testFolder, { recursive: true, force: true });
  }

  testFolder = null;
});

describe("writePrivateFile", () => {
  test("saves a file only its owner can read", async () => {
    testFolder = await mkdtemp(join(tmpdir(), "bridge-private-file-"));
    const answerPath = join(testFolder, "answer.md");

    await writePrivateFile(answerPath, "# Answer\n");

    expect(await readFile(answerPath, "utf8")).toBe("# Answer\n");

    const isWindows = process.platform == "win32";

    if (isWindows == false) {
      expect((await stat(answerPath)).mode & 0o777).toBe(0o600);
    }
  });

  test("replaces an older file whole", async () => {
    testFolder = await mkdtemp(join(tmpdir(), "bridge-private-file-"));
    const answerPath = join(testFolder, "answer.md");

    await writeFile(answerPath, "old words that are longer");
    await writePrivateFile(answerPath, "new");

    expect(await readFile(answerPath, "utf8")).toBe("new");
  });

  test("replaces a link at the target instead of writing through it", async () => {
    testFolder = await mkdtemp(join(tmpdir(), "bridge-private-file-"));
    const linkedPath = join(testFolder, "linked.txt");
    const answerPath = join(testFolder, "answer.md");

    await writeFile(linkedPath, "keep me");
    await symlink(linkedPath, answerPath);
    await writePrivateFile(answerPath, "answer");

    expect(await readFile(linkedPath, "utf8")).toBe("keep me");
    expect(await readFile(answerPath, "utf8")).toBe("answer");
  });

  test("removes the partial file when the swap fails", async () => {
    testFolder = await mkdtemp(join(tmpdir(), "bridge-private-file-"));
    const answerPath = join(testFolder, "answer.md");

    // A folder at the target lets the partial file be written but not swapped in.
    await mkdir(answerPath);

    await expect(writePrivateFile(answerPath, "answer")).rejects.toThrow();
    expect(await readdir(testFolder)).toEqual(["answer.md"]);
  });
});
