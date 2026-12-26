// Checks downloading the project archive.

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { design } from "@/providers/design/design.ts";
import {
  createDesignScript,
  createScriptedDesignTab,
} from "@/providers/design/fake-design-tab.ts";

describe("downloadZip", function describeDownloadZip() {
  test("writes the project archive", async function writesProjectArchive() {
    const directory = await mkdtemp(join(tmpdir(), "design-zip-"));

    try {
      const script = createDesignScript({
        zipBase64: Buffer.from("zip-bytes").toString("base64"),
      });
      const archivePath = await design.downloadZip(
        createScriptedDesignTab(script),
        "p1",
        directory,
      );
      const saved = await readFile(archivePath, "utf8");

      expect(archivePath).toBe(join(directory, "p1.zip"));
      expect(saved).toBe("zip-bytes");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("throws when the archive reply fails", async function throwsWhenArchiveFails() {
    const directory = await mkdtemp(join(tmpdir(), "design-zip-"));

    try {
      const script = createDesignScript({ zipStatus: 500 });

      await expect(
        design.downloadZip(createScriptedDesignTab(script), "p1", directory),
      ).rejects.toThrow("zip download failed (500)");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
