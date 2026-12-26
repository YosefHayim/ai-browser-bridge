import { describe, expect, test } from "vitest";
import { flow } from "./flow.ts";
import { freshClipUrl, ScriptedFlowPage } from "./scripted-flow-page.ts";

describe("GoogleFlow", () => {
  test("generateClip clicks Create and errors when the start slot is missing", async () => {
    const page = new ScriptedFlowPage();
    const clip = await flow.generateClip(
      page,
      "a cat surfing",
      "start-frame.png",
    );

    expect(page.clicks).toContain(
      'button:has-text("Create"):not([aria-haspopup])',
    );
    expect(clip).toEqual({
      id: "clip-new",
      url: freshClipUrl,
      index: 0,
    });

    const missing = new ScriptedFlowPage();

    missing.missingClick = true;

    await expect(
      flow.generateClip(missing, "a cat surfing", "start-frame.png"),
    ).rejects.toThrow(
      "Flow: the Start frame did not attach after retries; aborting before generation.",
    );
  }, 30_000);

  test("generateClip uploads the start image through the prompt box ingredients menu", async () => {
    const page = new ScriptedFlowPage();

    page.isFramesComposerShown = false;
    page.isPromptShown = false;
    page.newProjectMissingTries = 2;

    const clip = await flow.generateClip(
      page,
      "a cat surfing",
      "start-frame.png",
    );

    expect(page.visits).toContain("https://flow.google.com/");
    expect(page.isPromptShown).toBe(true);
    expect(page.chosenFiles).toEqual(["start-frame.png"]);
    expect(page.clicks).toContain(
      'mat-dialog-actions button:has-text("I agree")',
    );
    expect(page.isAddMenuOpen).toBe(false);
    expect(page.isVideoChosen).toBe(true);
    expect(page.isSingleChosen).toBe(true);
    expect(page.isSettingsOpen).toBe(false);

    const uploadCheck = page.evaluated.indexOf("isFlowUploadReady");
    const knownClipsRead = page.evaluated.indexOf("listClipMediaUrls");

    expect(knownClipsRead).toBeGreaterThan(uploadCheck);
    expect(clip).toEqual({
      id: "clip-new",
      url: freshClipUrl,
      index: 0,
    });

    const refused = new ScriptedFlowPage();

    refused.isFramesComposerShown = false;
    refused.canChooseFiles = false;

    await expect(
      flow.generateClip(refused, "a cat surfing", "start-frame.png"),
    ).rejects.toThrow("Flow: could not upload the start image.");
  }, 30_000);

  test("generateClip uses the prompt box when its Frames mode shows Start and End", async () => {
    const page = new ScriptedFlowPage();

    page.isPromptShown = true;

    const clip = await flow.generateClip(
      page,
      "a cat surfing",
      "start-frame.png",
    );

    expect(page.chosenFiles).toEqual(["start-frame.png"]);
    expect(page.isVideoChosen).toBe(true);
    expect(clip.id).toBe("clip-new");
  }, 30_000);
});
