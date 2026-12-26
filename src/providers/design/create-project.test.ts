// Checks creating blank projects and projects from a first prompt.

import { describe, expect, test } from "vitest";
import { design } from "@/providers/design/design.ts";
import {
  createDesignScript,
  createScriptedDesignTab,
  getCallField,
  HOME_COMPOSER,
  PROJECT_URL,
} from "@/providers/design/fake-design-tab.ts";

const HOME_SEND = '[data-testid="home-composer-send"]';

describe("createProject", function describeCreateProject() {
  test("creates a blank project", async function createsBlankProject() {
    const script = createDesignScript({
      replies: {
        CreateProject: { projectId: "p1" },
        GetProject: { projectId: "p1", name: "Deck" },
      },
    });
    const project = await design.createProject(
      createScriptedDesignTab(script),
      "Deck",
    );

    expect(project.id).toBe("p1");
    expect(project.name).toBe("Deck");
    expect(project.url).toBe(PROJECT_URL);
    expect(getCallField(script, "CreateProject", "name")).toBe("Deck");
  });

  test("creates a project from the home composer", async function createsFromPrompt() {
    const script = createDesignScript({
      present: [HOME_COMPOSER],
      urlAfterClick: "https://claude.ai/design/p/p9",
      replies: {
        UpdateProject: {},
        GetProject: { projectId: "p9", name: "Deck" },
      },
    });
    const project = await design.createProject(
      createScriptedDesignTab(script),
      "Deck",
      "Make a deck",
    );

    expect(project).toMatchObject({ id: "p9", name: "Deck" });
    expect(script.filled).toEqual(["Make a deck"]);
    expect(script.clicked).toEqual([HOME_SEND]);
    expect(getCallField(script, "UpdateProject", "name")).toBe("Deck");
  });

  test("reports a project that kept its generated name", async function reportsGeneratedName() {
    const script = createDesignScript({
      present: [HOME_COMPOSER],
      urlAfterClick: "https://claude.ai/design/p/p9",
      replies: {
        UpdateProject: {},
        GetProject: { projectId: "p9", name: "Untitled deck" },
      },
    });

    await expect(
      design.createProject(
        createScriptedDesignTab(script),
        "Deck",
        "Make a deck",
      ),
    ).rejects.toThrow('kept its generated name instead of "Deck"');
  });

  test("throws when the home composer is missing", async function throwsWhenHomeComposerMissing() {
    const script = createDesignScript();

    await expect(
      design.createProject(
        createScriptedDesignTab(script),
        "Deck",
        "Make a deck",
      ),
    ).rejects.toThrow("home composer");
    expect(script.serviceCalls).toEqual([]);
  });
});

describe("createProject extras", function describeCreateProjectExtras() {
  test("clicks a home template and attaches a file", async function clicksTemplateAndFile() {
    const script = createDesignScript({
      present: [
        '[data-testid="home-composer-input"]',
        '[data-testid="composer-import-button"]',
      ],
      templateReady: true,
      pickFilesOk: true,
      urlAfterClick: "https://claude.ai/design/p/p9",
      replies: {
        UpdateProject: {},
        GetProject: { projectId: "p9", name: "Deck" },
      },
    });
    const project = await design.createProject(
      createScriptedDesignTab(script),
      "Deck",
      "Make a deck",
      { template: "slides", filePaths: ["/tmp/notes.txt"] },
    );

    expect(project).toMatchObject({ id: "p9", name: "Deck" });
    expect(script.clickedLabels).toContain("Slides");
    expect(script.pickedPaths).toEqual(["/tmp/notes.txt"]);
    expect(script.filled).toEqual(["Make a deck"]);
  });

  test("throws when a template has no prompt", async function throwsWhenTemplateHasNoPrompt() {
    const script = createDesignScript();

    await expect(
      design.createProject(createScriptedDesignTab(script), "Deck", undefined, {
        template: "Slides",
      }),
    ).rejects.toThrow("template needs a prompt");
  });
});
