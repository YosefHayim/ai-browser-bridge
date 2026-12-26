import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, test } from "vitest";
import {
  getInstalledPackageVersion,
  isProcessOutdated,
} from "@/background-chrome/installed-version.ts";

describe("isProcessOutdated", () => {
  test("is true when the package on disk has another version", () => {
    expect(isProcessOutdated("0.9.1", "0.10.0")).toBe(true);
  });

  test("is false when the versions match", () => {
    expect(isProcessOutdated("0.9.1", "0.9.1")).toBe(false);
  });

  test("is false when a version cannot be read", () => {
    expect(isProcessOutdated(null, "0.9.1")).toBe(false);
    expect(isProcessOutdated("0.9.1", null)).toBe(false);
  });
});

describe("getInstalledPackageVersion", () => {
  test("reads the version of the package above the running file", async () => {
    const packageFolder = await mkdtemp(join(tmpdir(), "installed-version-"));

    try {
      await mkdir(join(packageFolder, "dist"));
      await writeFile(
        join(packageFolder, "package.json"),
        JSON.stringify({ name: "ai-browser-bridge", version: "1.2.3" }),
      );
      const builtFile = pathToFileURL(
        join(packageFolder, "dist", "hold-chrome.mjs"),
      );

      await expect(getInstalledPackageVersion(builtFile.href)).resolves.toBe(
        "1.2.3",
      );
    } finally {
      await rm(packageFolder, { recursive: true, force: true });
    }
  });

  test("reads this repository's own version when run from source", async () => {
    const version = await getInstalledPackageVersion();

    expect(version).toMatch(/^\d+\.\d+\.\d+/);
  });
});
