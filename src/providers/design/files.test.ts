// Checks listing, uploading, deleting and downloading project files.

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { design } from "@/providers/design/design.ts";
import {
  createDesignScript,
  createScriptedDesignTab,
  expectMissingOrganization,
  getCallField,
  PROJECT_URL,
  STOP_CONTROL,
} from "@/providers/design/fake-design-tab.ts";

describe("listFiles", function describeListFiles() {
  test("lists one file", async function listsOneFile() {
    const script = createDesignScript({
      replies: {
        ListFiles: {
          entries: [
            {
              path: "index.html",
              type: "file",
              size: "4",
              contentType: "text/html",
              updatedAt: "2026-01-01T00:00:00Z",
            },
          ],
          total: 1,
        },
      },
    });
    const files = await design.listFiles(createScriptedDesignTab(script), "p1");

    expect(files).toEqual([
      {
        path: "index.html",
        kind: "file",
        size: 4,
        mimeType: "text/html",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ]);
  });

  test("throws without an organization", async function throwsWithoutOrganization() {
    const script = createDesignScript({ organizationUuid: null });

    await expectMissingOrganization(() =>
      design.listFiles(createScriptedDesignTab(script), "p1"),
    );
  });
});

describe("putFiles", function describePutFiles() {
  test("writes a local file into the project", async function writesLocalFile() {
    const directory = await mkdtemp(join(tmpdir(), "design-put-"));

    try {
      const filePath = join(directory, "note.txt");

      await writeFile(filePath, "harbor\n");

      const script = createDesignScript({
        url: PROJECT_URL,
        replies: {
          WriteFiles: { files: [{ path: "note.txt", version: "3" }] },
        },
      });
      const stored = await design.putFiles(
        createScriptedDesignTab(script),
        "p1",
        [filePath],
      );
      const uploads = getCallField(script, "WriteFiles", "files");

      expect(stored).toEqual([{ path: "note.txt", version: "3" }]);
      expect(getCallField(script, "WriteFiles", "deduplicate")).toBe(false);
      expect(uploads).toEqual([
        {
          path: "note.txt",
          data: Buffer.from("harbor\n").toString("base64"),
          mimeType: "text/plain",
          encoding: "base64",
        },
      ]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("throws while a turn is running", async function throwsWhileTurnRunning() {
    const script = createDesignScript({
      url: PROJECT_URL,
      present: [STOP_CONTROL],
    });

    await expect(
      design.putFiles(createScriptedDesignTab(script), "p1", ["note.txt"]),
    ).rejects.toThrow("running a turn");
    expect(script.serviceCalls).toEqual([]);
  });
});

describe("deleteFiles", function describeDeleteFiles() {
  test("deletes a project file", async function deletesProjectFile() {
    const script = createDesignScript({
      url: PROJECT_URL,
      replies: { DeleteFile: { deleted: 1 } },
    });
    const removed = await design.deleteFiles(
      createScriptedDesignTab(script),
      "p1",
      ["note.txt"],
    );

    expect(removed).toEqual([{ path: "note.txt", deleted: 1 }]);
  });

  test("throws while a turn is running", async function throwsWhileTurnRunning() {
    const script = createDesignScript({
      url: PROJECT_URL,
      present: [STOP_CONTROL],
    });

    await expect(
      design.deleteFiles(createScriptedDesignTab(script), "p1", ["note.txt"]),
    ).rejects.toThrow("running a turn");
    expect(script.serviceCalls).toEqual([]);
  });
});

describe("downloadFiles", function describeDownloadFiles() {
  test("writes the listed file", async function writesListedFile() {
    const directory = await mkdtemp(join(tmpdir(), "design-download-"));

    try {
      const script = createDesignScript({
        replies: {
          ListFiles: {
            entries: [{ path: "index.html", type: "file" }],
            total: 1,
          },
          GetFile: { content: Buffer.from("hi").toString("base64") },
        },
      });
      const written = await design.downloadFiles(
        createScriptedDesignTab(script),
        "p1",
        directory,
      );
      const saved = await readFile(written[0] ?? "", "utf8");

      expect(written).toEqual([join(directory, "index.html")]);
      expect(saved).toBe("hi");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("throws when the file reply fails", async function throwsWhenFileReplyFails() {
    const directory = await mkdtemp(join(tmpdir(), "design-download-"));

    try {
      const script = createDesignScript({
        failures: {
          GetFile: {
            status: 404,
            serviceMessage: JSON.stringify({ message: "missing file" }),
          },
        },
      });

      await expect(
        design.downloadFiles(createScriptedDesignTab(script), "p1", directory, [
          "missing.txt",
        ]),
      ).rejects.toThrow("missing file");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("throws when a path escapes the folder", async function throwsWhenPathEscapes() {
    const directory = await mkdtemp(join(tmpdir(), "design-download-"));

    try {
      const script = createDesignScript();

      await expect(
        design.downloadFiles(createScriptedDesignTab(script), "p1", directory, [
          "../secret.txt",
        ]),
      ).rejects.toThrow("escapes the download folder");
      expect(script.serviceCalls).toEqual([]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
