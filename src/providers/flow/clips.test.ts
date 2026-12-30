import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { flow } from "./flow.ts";
import { ScriptedFlowPage } from "./scripted-flow-page.ts";

// Writing is real unless a test makes one write fail.
vi.mock(import("node:fs/promises"), async (importOriginal) => {
  const filesModule = await importOriginal();

  return { ...filesModule, writeFile: vi.fn(filesModule.writeFile) };
});

const clipFileUrl =
  "https://labs.google/fx/api/trpc/media.getMediaUrlRedirect?name=clip-one";

describe("GoogleFlow", () => {
  test("listClips reads clip ids and errors when the studio is missing", async () => {
    expect(flow.homeUrl).toBe("https://flow.google.com/");
    expect(flow.id).toBe("flow");
    expect(flow.label).toBe("Flow");

    const page = new ScriptedFlowPage();
    const clips = await flow.listClips(page);

    expect(page.evaluated).toEqual(["listClipMediaUrls"]);
    expect(clips).toEqual([
      {
        id: "clip-one",
        url: clipFileUrl,
        index: 1,
      },
    ]);

    const missing = new ScriptedFlowPage();

    missing.missingRead = "listClipMediaUrls";

    await expect(flow.listClips(missing)).rejects.toThrow(
      "Flow clip list is missing.",
    );
  });

  test("downloadClips fetches the clip and errors when the file is missing", async () => {
    const directory = await mkdtemp(join(tmpdir(), "flow-clips-"));

    try {
      const page = new ScriptedFlowPage();
      const savedPaths = await flow.downloadClips(page, directory);
      const savedPath = savedPaths[0];

      expect(page.visits).toEqual([clipFileUrl]);

      if (savedPath == null) {
        throw new Error("Flow clip file was not saved.");
      }

      const savedClip = await readFile(savedPath, "utf8");

      expect(savedClip).toBe("hi");

      const missing = new ScriptedFlowPage();

      missing.downloadStatus = 404;

      await expect(
        flow.downloadClips(missing, directory, "missing-clip"),
      ).rejects.toThrow("Flow clip download failed (404) for missing-clip");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("downloadClips keeps the earlier file when a clip is saved again", async () => {
    const directory = await mkdtemp(join(tmpdir(), "flow-clips-"));

    try {
      const page = new ScriptedFlowPage();
      const firstPaths = await flow.downloadClips(page, directory, "clip-one");

      page.fileBase64 = "eW8=";

      const secondPaths = await flow.downloadClips(page, directory, "clip-one");

      expect(firstPaths).toEqual([join(directory, "clip-one.mp4")]);
      expect(secondPaths).toEqual([join(directory, "clip-one-2.mp4")]);
      await expect(
        readFile(join(directory, "clip-one.mp4"), "utf8"),
      ).resolves.toBe("hi");
      await expect(
        readFile(join(directory, "clip-one-2.mp4"), "utf8"),
      ).resolves.toBe("yo");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("downloadClips leaves no empty file when writing the clip fails", async () => {
    const directory = await mkdtemp(join(tmpdir(), "flow-clips-"));

    try {
      const page = new ScriptedFlowPage();

      vi.mocked(writeFile).mockRejectedValueOnce(
        new Error("The disk is full."),
      );

      await expect(
        flow.downloadClips(page, directory, "clip-one"),
      ).rejects.toThrow("The disk is full.");
      await expect(readdir(directory)).resolves.toEqual([]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("downloadClips never saves a clip outside the chosen folder", async () => {
    const parentDirectory = await mkdtemp(join(tmpdir(), "flow-clips-"));
    const directory = join(parentDirectory, "clips");

    try {
      const page = new ScriptedFlowPage();

      await expect(
        flow.downloadClips(page, directory, "../outside"),
      ).rejects.toThrow("Flow clip id is not a safe file name: ../outside");

      const savedNames = await readdir(parentDirectory);

      expect(savedNames).toEqual([]);
    } finally {
      await rm(parentDirectory, { recursive: true, force: true });
    }
  });

  test("renameClip clicks Rename and errors when the clip is missing", async () => {
    const page = new ScriptedFlowPage();

    await flow.renameClip(page, "clip-one", "Harbor");

    expect(page.clicks).toContain("Rename");
    expect(page.filled).toEqual(["Harbor"]);

    const missing = new ScriptedFlowPage();

    missing.missingClick = true;

    await expect(
      flow.renameClip(missing, "clip-one", "Harbor"),
    ).rejects.toThrow("Flow clip not found: clip-one");
  });

  test("deleteClip clicks Move to trash and errors when the clip is missing", async () => {
    const page = new ScriptedFlowPage();

    await flow.deleteClip(page, "clip-one");

    expect(page.clicks).toContain("Move to trash");

    const missing = new ScriptedFlowPage();

    missing.missingClick = true;

    await expect(flow.deleteClip(missing, "clip-one")).rejects.toThrow(
      "Flow clip not found: clip-one",
    );
  });

  test("a clip is added to a scene, and a missing clip is reported", async () => {
    const page = new ScriptedFlowPage();

    await flow.addClipToScene(page, "clip-one");

    expect(page.clicks).toContain("Add to scene");

    const missing = new ScriptedFlowPage();

    missing.missingClick = true;

    await expect(flow.addClipToScene(missing, "clip-one")).rejects.toThrow(
      "Flow clip not found: clip-one",
    );
  });

  test("reuseClip clicks Add to prompt and errors when the clip is missing", async () => {
    const page = new ScriptedFlowPage();

    await flow.reuseClip(page, "clip-one");

    expect(page.clicks).toContain("Add to prompt");

    const missing = new ScriptedFlowPage();

    missing.missingClick = true;

    await expect(flow.reuseClip(missing, "clip-one")).rejects.toThrow(
      "Flow clip not found: clip-one",
    );
  });
});
