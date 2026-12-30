import { describe, expect, test, vi } from "vitest";
import { flow } from "./flow.ts";
import { ScriptedFlowPage } from "./scripted-flow-page.ts";

vi.mock(import("node:timers/promises"), async (importOriginal) => {
  const timersModule = await importOriginal();

  return {
    ...timersModule,
    setTimeout: vi.fn(
      async () => {},
    ) as unknown as typeof timersModule.setTimeout,
  };
});

describe("GoogleFlow", () => {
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
});
