// Scripts Flow evaluate results and clicks for one method at a time.
// A list checks the page read. A change checks the click, then the missing control.

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { flow } from "./flow.ts";

const clipUrls = [
  "blob:https://labs.google/skip-me",
  "/fx/api/trpc/media.getMediaUrlRedirect?name=clip-one",
  "/fx/api/trpc/media.getMediaUrlRedirect?name=clip-one",
];

const clipFileUrl =
  "https://labs.google/fx/api/trpc/media.getMediaUrlRedirect?name=clip-one";

const freshClipUrl =
  "https://labs.google/fx/api/trpc/media.getMediaUrlRedirect?name=clip-new";

const projectLinks = [
  { href: "/fx/tools/flow/project/proj-one", title: "Cat\n  film" },
  {
    href: "/fx/tools/flow/project/proj-one/edit/scene",
    title: "Cat film",
  },
];

const ingredientUrls = [
  "/fx/api/trpc/media.getMediaUrlRedirect?name=ing-a",
  "/fx/api/trpc/media.getMediaUrlRedirect?name=ing-a",
];

class ScriptedFlowPage implements ChromeTab {
  readonly visits: string[] = [];
  readonly clicks: string[] = [];
  readonly evaluated: string[] = [];
  readonly filled: string[] = [];
  missingClick = false;
  missingRead = "";
  downloadStatus = 200;
  fileBase64 = "aGk=";
  removedIngredient = false;
  pickerOpen = false;
  isFramesComposerShown = true;
  isAddMenuOpen = false;
  canPickFiles = true;
  isPromptShown = false;
  newProjectMissingTries = 0;
  isVideoChosen = false;
  isSingleChosen = false;
  isSettingsOpen = false;
  readonly pickedFiles: string[] = [];
  private currentUrl: string;

  constructor(
    currentUrl = "https://labs.google/fx/tools/flow/project/proj-one",
  ) {
    this.currentUrl = currentUrl;
  }

  url(): string {
    return this.currentUrl;
  }

  async goto(url: string): Promise<void> {
    this.visits.push(url);
    this.currentUrl = url;
  }

  async count(): Promise<number> {
    return 0;
  }

  async fill(selectors: readonly string[], prompt: string): Promise<boolean> {
    void selectors;

    this.filled.push(prompt);

    if (this.missingClick) {
      return false;
    }

    return true;
  }

  async clickFirst(selectors: readonly string[]): Promise<boolean> {
    const selector = selectors.join(",");

    this.clicks.push(selector);

    if (this.missingClick) {
      return false;
    }

    if (selector.includes("ingredient-remove")) {
      this.removedIngredient = true;
    }

    if (selector.includes("Add ingredients")) {
      this.isAddMenuOpen = true;
    }

    if (selector.includes("Add to prompt")) {
      this.isAddMenuOpen = false;
    }

    if (selector.includes("Settings trigger")) {
      this.isSettingsOpen = true;
    }

    if (selector.includes("Video") && this.isSettingsOpen) {
      this.isVideoChosen = true;
    }

    if (selector.includes("x1") && this.isVideoChosen) {
      this.isSingleChosen = true;
    }

    return true;
  }

  async pressEnter(): Promise<void> {
    this.clicks.push("Enter");
  }

  async pressEscape(): Promise<void> {
    this.clicks.push("Escape");
    this.isSettingsOpen = false;
  }

  async clickLabel(label: string): Promise<boolean> {
    this.clicks.push(label);

    if (this.missingClick) {
      return false;
    }

    return true;
  }

  async clickText(label: string): Promise<boolean> {
    this.clicks.push(label);

    if (this.missingClick) {
      return false;
    }

    switch (label) {
      case "New project":
        if (this.newProjectMissingTries > 0) {
          this.newProjectMissingTries -= 1;

          return false;
        }

        this.isPromptShown = true;
        break;
      case "Start":
        this.pickerOpen = true;
        break;
      case "Add to Prompt":
        this.pickerOpen = false;
        break;
    }

    return true;
  }

  async hover(selector: string): Promise<boolean> {
    this.clicks.push(selector);

    if (this.missingClick) {
      return false;
    }

    return true;
  }

  async setInputFiles(): Promise<boolean> {
    if (this.missingClick) {
      return false;
    }

    return true;
  }

  async pickFiles(
    clickSelectors: readonly string[],
    paths: readonly string[],
  ): Promise<boolean> {
    this.clicks.push(clickSelectors.join(","));
    this.pickedFiles.push(...paths);

    return this.canPickFiles;
  }

  async evaluate<Argument, Expected>(
    browserFunction: (argument: Argument) => Expected | Promise<Expected>,
    argument?: Argument,
  ): Promise<Expected> {
    const functionName = browserFunction.name;

    this.evaluated.push(functionName);

    if (typeof argument == "string" && argument.startsWith("https://")) {
      this.visits.push(argument);
    }

    if (this.missingRead == functionName) {
      return null as Expected;
    }

    switch (functionName) {
      case "listClipMediaUrls":
        return clipUrls as Expected;
      case "listProjectLinks":
        return projectLinks as Expected;
      case "listIngredientMediaUrls":
        if (this.removedIngredient) {
          return [] as Expected;
        }

        return ingredientUrls as Expected;
      case "tagFlowControl":
        return true as Expected;
      case "tagIngredientRemove":
        return true as Expected;
      case "getFlowConfirmLabel":
        return "" as Expected;
      case "pressEscape":
        return true as Expected;
      case "isFramesComposerShown":
        return this.isFramesComposerShown as Expected;
      case "isFlowPromptShown":
        return this.isPromptShown as Expected;
      case "isFlowAddMenuOpen":
        return this.isAddMenuOpen as Expected;
      case "isFlowUploadReady":
        return true as Expected;
      case "isFlowSingleVideoChosen":
        return (this.isVideoChosen && this.isSingleChosen) as Expected;
      case "isFlowPickerOpen":
        return this.pickerOpen as Expected;
      case "isStartFrameShown":
        return true as Expected;
      case "getTopClipUrl":
        return freshClipUrl as Expected;
      case "getGenerationStatus":
        return {
          generating: false,
          failed: false,
          percent: "",
        } as Expected;
      case "listFlowModelLabels":
        return ["Veo 3.1", "Settings"] as Expected;
      case "getClipFile":
        return {
          status: this.downloadStatus,
          fileBase64: this.fileBase64,
        } as Expected;
      default:
        throw new Error(`No script for ${functionName}`);
    }
  }

  async close(): Promise<void> {}
}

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

  test("listProjects reads project links and errors when the studio is missing", async () => {
    const page = new ScriptedFlowPage();
    const projects = await flow.listProjects(page);

    expect(page.evaluated).toEqual(["listProjectLinks"]);
    expect(projects).toEqual([
      {
        id: "proj-one",
        title: "Cat film",
        url: "https://flow.google.com/project/proj-one",
      },
    ]);

    const missing = new ScriptedFlowPage();

    missing.missingRead = "listProjectLinks";

    await expect(flow.listProjects(missing)).rejects.toThrow(
      "Flow project list is missing.",
    );
  });

  test("listProjects reads the grid on Flow home and returns to the open project", async () => {
    const projectAddress = "https://flow.google.com/project/proj-one";
    const page = new ScriptedFlowPage(projectAddress);
    const projects = await flow.listProjects(page);

    expect(page.visits).toEqual(["https://flow.google.com/", projectAddress]);
    expect(page.url()).toBe(projectAddress);
    expect(projects.map((project) => project.id)).toEqual(["proj-one"]);
  });

  test("chooseModel clicks the name the menu shows", async () => {
    const page = new ScriptedFlowPage();
    const chosen = await flow.chooseModel(page, "Veo 3.1");

    expect(chosen).toBe("Veo 3.1");
    expect(page.clicks).toContain('button[aria-label="Select model family"]');
    expect(page.clicks).toContain("Veo 3.1");

    const unlisted = new ScriptedFlowPage();

    await expect(flow.chooseModel(unlisted, "zzzz")).rejects.toThrow(
      'Flow: no model matches "zzzz". Available: Veo 3.1',
    );

    const missing = new ScriptedFlowPage();

    missing.missingClick = true;

    await expect(flow.chooseModel(missing, "Veo 3.1")).rejects.toThrow(
      "Flow: the model menu was not found.",
    );
  });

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
    expect(page.pickedFiles).toEqual(["start-frame.png"]);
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
    refused.canPickFiles = false;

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

    expect(page.pickedFiles).toEqual(["start-frame.png"]);
    expect(page.isVideoChosen).toBe(true);
    expect(clip.id).toBe("clip-new");
  }, 30_000);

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

  test("renameProject clicks Rename and errors when the menu is missing", async () => {
    const page = new ScriptedFlowPage();

    await flow.renameProject(page, "Harbor");

    expect(page.clicks).toContain('[data-bridge-more="1"]');
    expect(page.clicks).toContain("Rename");

    const missing = new ScriptedFlowPage();

    missing.missingRead = "tagFlowControl";

    await expect(flow.renameProject(missing, "Harbor")).rejects.toThrow(
      "Flow control not found: more options",
    );
  });

  test("deleteProject clicks Delete and errors when the menu is missing", async () => {
    const page = new ScriptedFlowPage();

    await flow.deleteProject(page);

    expect(page.clicks).toContain("Delete");

    const missing = new ScriptedFlowPage();

    missing.missingRead = "tagFlowControl";

    await expect(flow.deleteProject(missing)).rejects.toThrow(
      "Flow control not found: more options",
    );
  });

  test("listIngredients reads ingredient ids and errors when the composer is missing", async () => {
    const page = new ScriptedFlowPage();
    const ingredients = await flow.listIngredients(page);

    expect(page.evaluated).toEqual(["listIngredientMediaUrls"]);
    expect(ingredients).toEqual([
      {
        id: "ing-a",
        url: "https://labs.google/fx/api/trpc/media.getMediaUrlRedirect?name=ing-a",
        index: 0,
      },
    ]);

    const missing = new ScriptedFlowPage();

    missing.missingRead = "listIngredientMediaUrls";

    await expect(flow.listIngredients(missing)).rejects.toThrow(
      "Flow ingredient list is missing.",
    );
  });

  test("removeIngredient clicks the cancel control and errors when it is missing", async () => {
    const page = new ScriptedFlowPage();

    await flow.removeIngredient(page, "ing-a");

    expect(page.clicks).toContain('[data-bridge-ingredient-remove="1"]');

    const missing = new ScriptedFlowPage();

    missing.missingRead = "tagIngredientRemove";

    await expect(flow.removeIngredient(missing, "ing-a")).rejects.toThrow(
      "Flow ingredient not found: ing-a",
    );
  });

  test("clearIngredients removes the ingredient and errors when cancel is missing", async () => {
    const page = new ScriptedFlowPage();
    const removed = await flow.clearIngredients(page);

    expect(removed).toBe(1);
    expect(page.clicks).toContain('[data-bridge-ingredient-remove="1"]');

    const missing = new ScriptedFlowPage();

    missing.missingRead = "tagIngredientRemove";

    await expect(flow.clearIngredients(missing)).rejects.toThrow(
      "Flow ingredient not found: ing-a",
    );
  });
});
