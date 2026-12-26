import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { flow } from "./flow.ts";
import { ScriptedFlowPage } from "./scripted-flow-page.ts";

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

  test("extendClip clicks Add to scene and errors when the clip is missing", async () => {
    const page = new ScriptedFlowPage();

    await flow.extendClip(page, "clip-one", "keep going");

    expect(page.clicks).toContain("Add to scene");

    const missing = new ScriptedFlowPage();

    missing.missingClick = true;

    await expect(
      flow.extendClip(missing, "clip-one", "keep going"),
    ).rejects.toThrow("Flow clip not found: clip-one");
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
