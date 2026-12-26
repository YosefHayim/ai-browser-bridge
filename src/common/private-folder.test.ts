import { chmod, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { createBridgeFolder, createPrivateFolder } from "./private-folder.ts";

const ownerOnlyFolderMode = 0o700;
const permissionBits = 0o777;
let testFolder: string | null = null;

afterEach(async () => {
  if (testFolder != null) {
    await rm(testFolder, { recursive: true, force: true });
  }

  testFolder = null;
});

describe("createPrivateFolder", () => {
  test.skipIf(process.platform == "win32")(
    "creates a folder only its owner can open",
    async () => {
      testFolder = await mkdtemp(join(tmpdir(), "bridge-private-"));
      const privateFolder = join(testFolder, "profile", "chrome");

      await createPrivateFolder(privateFolder);

      const folderStats = await stat(privateFolder);

      expect(folderStats.mode & permissionBits).toBe(ownerOnlyFolderMode);
    },
  );

  test.skipIf(process.platform == "win32")(
    "leaves the mode of an existing folder alone",
    async () => {
      testFolder = await mkdtemp(join(tmpdir(), "bridge-private-"));
      await chmod(testFolder, 0o755);

      await createPrivateFolder(testFolder);

      const folderStats = await stat(testFolder);

      expect(folderStats.mode & permissionBits).toBe(0o755);
    },
  );

  test.skipIf(process.platform == "win32")(
    "createBridgeFolder closes an existing folder that others could open",
    async () => {
      testFolder = await mkdtemp(join(tmpdir(), "bridge-private-"));
      await chmod(testFolder, 0o755);

      await createBridgeFolder(testFolder);

      const folderStats = await stat(testFolder);

      expect(folderStats.mode & permissionBits).toBe(ownerOnlyFolderMode);
    },
  );

  test("refuses a path that is a file", async () => {
    testFolder = await mkdtemp(join(tmpdir(), "bridge-private-"));
    const filePath = join(testFolder, "not-a-folder");

    await writeFile(filePath, "x");

    await expect(createPrivateFolder(filePath)).rejects.toThrow();
  });
});
