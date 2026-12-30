import { describe, expect, test, vi } from "vitest";
import { createProject, renameProject } from "./page.ts";
import { ScriptedProjectsPage } from "./scripted-projects-page.ts";

vi.mock(import("node:timers/promises"), async (importOriginal) => {
  const timersModule = await importOriginal();

  return {
    ...timersModule,
    setTimeout: vi.fn(
      async () => {},
    ) as unknown as typeof timersModule.setTimeout,
  };
});

describe("createProject", () => {
  test("is done once the new project is in the list", async () => {
    const page = new ScriptedProjectsPage([]);

    await createProject(page, "Bridge");

    expect(page.projects).toEqual([{ id: "g-p-created", name: "Bridge" }]);
  });

  test("fails when ChatGPT adds no project, even if an older one has the name", async () => {
    const page = new ScriptedProjectsPage([{ id: "g-p-old", name: "Bridge" }]);

    page.refusesChanges = true;

    await expect(createProject(page, "Bridge")).rejects.toThrow(
      "ChatGPT did not confirm the new project Bridge.",
    );
  });
});

describe("renameProject", () => {
  test("renames only the project with exactly that name", async () => {
    const page = new ScriptedProjectsPage([
      { id: "g-p-notes", name: "Bridge notes" },
      { id: "g-p-bridge", name: "Bridge" },
    ]);

    await renameProject(page, "Bridge", "Bridge app");

    expect(page.projects).toEqual([
      { id: "g-p-notes", name: "Bridge notes" },
      { id: "g-p-bridge", name: "Bridge app" },
    ]);
  });

  test("changes nothing when only a longer name contains the words", async () => {
    const page = new ScriptedProjectsPage([
      { id: "g-p-notes", name: "Bridge notes" },
    ]);

    await expect(renameProject(page, "Bridge", "Bridge app")).rejects.toThrow(
      "Could not find the ChatGPT project Bridge.",
    );
    expect(page.projects).toEqual([{ id: "g-p-notes", name: "Bridge notes" }]);
  });

  test("changes nothing when two projects have the same name", async () => {
    const page = new ScriptedProjectsPage([
      { id: "g-p-one", name: "Bridge" },
      { id: "g-p-two", name: "Bridge" },
    ]);

    await expect(renameProject(page, "Bridge", "Bridge app")).rejects.toThrow(
      "Several projects are named Bridge.",
    );
    expect(page.projects).toEqual([
      { id: "g-p-one", name: "Bridge" },
      { id: "g-p-two", name: "Bridge" },
    ]);
  });

  test("fails when ChatGPT keeps the old name", async () => {
    const page = new ScriptedProjectsPage([
      { id: "g-p-bridge", name: "Bridge" },
    ]);

    page.refusesChanges = true;

    await expect(renameProject(page, "Bridge", "Bridge app")).rejects.toThrow(
      "ChatGPT did not confirm the new name of Bridge.",
    );
  });
});
