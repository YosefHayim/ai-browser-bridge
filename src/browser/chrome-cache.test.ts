import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { deleteCacheFolders, listCacheFolderSizes } from "./chrome-cache.ts";

describe("bridge Chrome cache", () => {
  let profileRoot = "";

  beforeEach(async () => {
    profileRoot = await mkdtemp(join(tmpdir(), "bridge-cache-"));

    await mkdir(join(profileRoot, "Default", "Cache", "Cache_Data"), {
      recursive: true,
    });
    await mkdir(join(profileRoot, "OptGuideOnDeviceModel"), {
      recursive: true,
    });
    await writeFile(
      join(profileRoot, "Default", "Cache", "Cache_Data", "f_000001"),
      "abcd",
    );
    await writeFile(
      join(profileRoot, "OptGuideOnDeviceModel", "weights"),
      "ab",
    );
    await writeFile(join(profileRoot, "Default", "Cookies"), "signed in");
  });

  afterEach(async () => {
    await rm(profileRoot, { recursive: true, force: true });
  });

  test("measures the cache folders and skips cookies", async () => {
    const folderSizes = await listCacheFolderSizes(profileRoot);

    expect(folderSizes).toEqual([
      { folder: "OptGuideOnDeviceModel", bytes: 2 },
      { folder: join("Default", "Cache"), bytes: 4 },
    ]);
  });

  test("deletes the cache folders and keeps cookies", async () => {
    const folderSizes = await listCacheFolderSizes(profileRoot);

    await deleteCacheFolders(profileRoot, folderSizes);

    expect(await listCacheFolderSizes(profileRoot)).toEqual([]);
    expect(await readdir(join(profileRoot, "Default"))).toEqual(["Cookies"]);
  });
});
