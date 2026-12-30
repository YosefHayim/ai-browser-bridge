// Checks that a project is deleted by its exact name, and reported as deleted
// only after it left the list.

import { describe, expect, test, vi } from "vitest";
import { deleteProject } from "./delete.ts";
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

describe("deleteProject", () => {
  test("deletes only the project with exactly that name", async () => {
    const page = new ScriptedProjectsPage([
      { id: "g-p-notes", name: "Bridge notes" },
      { id: "g-p-bridge", name: "Bridge" },
    ]);

    await deleteProject(page, "Bridge");

    expect(page.projects).toEqual([{ id: "g-p-notes", name: "Bridge notes" }]);
  });

  test("deletes nothing when only a longer name contains the words", async () => {
    const page = new ScriptedProjectsPage([
      { id: "g-p-notes", name: "Bridge notes" },
    ]);

    await expect(deleteProject(page, "Bridge")).rejects.toThrow(
      "No project Bridge.",
    );
    expect(page.projects).toEqual([{ id: "g-p-notes", name: "Bridge notes" }]);
  });

  test("deletes nothing when two projects have the same name", async () => {
    const page = new ScriptedProjectsPage([
      { id: "g-p-one", name: "Bridge" },
      { id: "g-p-two", name: "Bridge" },
    ]);

    await expect(deleteProject(page, "Bridge")).rejects.toThrow(
      "Several projects are named Bridge.",
    );
    expect(page.projects.length).toBe(2);
  });

  test("confirms in a window that comes late", async () => {
    const page = new ScriptedProjectsPage([
      { id: "g-p-bridge", name: "Bridge" },
    ]);

    page.readsBeforeConfirmWindow = 3;

    await deleteProject(page, "Bridge");

    expect(page.projects).toEqual([]);
  });

  test("does not trust a list that lost the other projects too", async () => {
    const page = new ScriptedProjectsPage([
      { id: "g-p-notes", name: "Bridge notes" },
      { id: "g-p-bridge", name: "Bridge" },
    ]);

    page.losesListAfterChange = true;

    await expect(deleteProject(page, "Bridge")).rejects.toThrow(
      "ChatGPT did not confirm that the project Bridge was deleted.",
    );
  });

  test("says the delete was sent when the list cannot be read afterwards", async () => {
    const page = new ScriptedProjectsPage([
      { id: "g-p-bridge", name: "Bridge" },
    ]);

    page.listStatusAfterChange = 429;

    await expect(deleteProject(page, "Bridge")).rejects.toThrow(
      "The change was sent, but it could not be checked. Look in ChatGPT before you repeat it.",
    );
  });

  test("fails when ChatGPT keeps the project", async () => {
    const page = new ScriptedProjectsPage([
      { id: "g-p-bridge", name: "Bridge" },
    ]);

    page.refusesChanges = true;

    await expect(deleteProject(page, "Bridge")).rejects.toThrow(
      "ChatGPT did not confirm that the project Bridge was deleted.",
    );
  });
});
