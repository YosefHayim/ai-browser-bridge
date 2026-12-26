// Checks listing, opening, renaming, copying, starring and deleting projects.

import { describe, expect, test } from "vitest";
import { design } from "@/providers/design/design.ts";
import {
  CHAT_COMPOSER,
  createDesignScript,
  createScriptedDesignTab,
  expectMissingOrganization,
  getCallField,
  getServiceCall,
  PROJECT_URL,
} from "@/providers/design/fake-design-tab.ts";

function createProjectListReply(): unknown {
  return {
    items: [
      {
        projectId: "p1",
        name: "Deck",
        viewedAt: "2026-01-01T00:00:00Z",
        isFavorite: true,
        isOwned: true,
        sharing: {
          scope: "SCOPE_ORG",
          linkPermission: "LINK_PERMISSION_EDIT",
        },
      },
      {
        projectId: "ds1",
        name: "Brand",
        type: "PROJECT_TYPE_DESIGN_SYSTEM",
      },
    ],
    cursor: "",
  };
}

describe("listProjects", function describeListProjects() {
  test("lists projects and skips design systems", async function listsProjects() {
    const script = createDesignScript({
      replies: { ListProjects: createProjectListReply() },
    });
    const projects = await design.listProjects(
      createScriptedDesignTab(script),
      "deck",
    );

    expect(projects).toEqual([
      {
        id: "p1",
        name: "Deck",
        kind: "projects",
        url: PROJECT_URL,
        marks: {
          viewedAt: "2026-01-01T00:00:00Z",
          favorite: true,
          owned: true,
          sharing: { access: "workspace", permission: "edit" },
        },
      },
    ]);
    expect(getServiceCall(script, "ListProjects").organizationUuid).toBe(
      "org-1",
    );
    expect(getCallField(script, "ListProjects", "q")).toBe("deck");
  });

  test("throws without an organization", async function throwsWithoutOrganization() {
    const script = createDesignScript({ organizationUuid: null });

    await expectMissingOrganization(() =>
      design.listProjects(createScriptedDesignTab(script)),
    );
    expect(script.serviceCalls).toEqual([]);
  });
});

describe("openProject", function describeOpenProject() {
  test("opens the project composer", async function opensProjectComposer() {
    const script = createDesignScript({ present: [CHAT_COMPOSER] });
    const opened = await design.openProject(
      createScriptedDesignTab(script),
      "p1",
    );

    expect(opened).toEqual({ projectId: "p1", url: PROJECT_URL });
    expect(script.urls).toEqual([PROJECT_URL]);
  });

  test("throws when the composer is missing", async function throwsWhenComposerMissing() {
    const script = createDesignScript();

    await expect(
      design.openProject(createScriptedDesignTab(script), "p1"),
    ).rejects.toThrow("composer");
  });
});

describe("renameProject", function describeRenameProject() {
  test("renames the project", async function renamesTheProject() {
    const script = createDesignScript({ replies: { UpdateProject: {} } });

    await design.renameProject(createScriptedDesignTab(script), "p1", "Next");

    expect(getCallField(script, "UpdateProject", "name")).toBe("Next");
  });

  test("throws without an organization", async function throwsWithoutOrganization() {
    const script = createDesignScript({ organizationUuid: null });

    await expectMissingOrganization(() =>
      design.renameProject(createScriptedDesignTab(script), "p1", "Next"),
    );
  });
});

describe("duplicateProject", function describeDuplicateProject() {
  test("returns the copy id", async function returnsCopyId() {
    const script = createDesignScript({
      replies: { DuplicateProject: { projectId: "p2" } },
    });
    const copyId = await design.duplicateProject(
      createScriptedDesignTab(script),
      "p1",
    );

    expect(copyId).toBe("p2");
    expect(getCallField(script, "DuplicateProject", "projectId")).toBe("p1");
  });

  test("throws without an organization", async function throwsWithoutOrganization() {
    const script = createDesignScript({ organizationUuid: null });

    await expectMissingOrganization(() =>
      design.duplicateProject(createScriptedDesignTab(script), "p1"),
    );
  });
});

describe("starProject", function describeStarProject() {
  test("stars the project", async function starsTheProject() {
    const script = createDesignScript({ replies: { SetProjectFavorite: {} } });

    await design.starProject(createScriptedDesignTab(script), "p1");

    expect(getCallField(script, "SetProjectFavorite", "favorite")).toBe(true);
  });

  test("throws without an organization", async function throwsWithoutOrganization() {
    const script = createDesignScript({ organizationUuid: null });

    await expectMissingOrganization(() =>
      design.starProject(createScriptedDesignTab(script), "p1"),
    );
  });
});

describe("deleteProject", function describeDeleteProject() {
  test("deletes the project", async function deletesTheProject() {
    const script = createDesignScript({ replies: { DeleteProject: {} } });

    await design.deleteProject(createScriptedDesignTab(script), "p1");

    expect(getServiceCall(script, "DeleteProject").methodName).toBe(
      "DeleteProject",
    );
  });

  test("throws without an organization", async function throwsWithoutOrganization() {
    const script = createDesignScript({ organizationUuid: null });

    await expectMissingOrganization(() =>
      design.deleteProject(createScriptedDesignTab(script), "p1"),
    );
  });
});

describe("setDesignSystems", function describeSetDesignSystems() {
  test("saves the chosen design systems", async function savesDesignSystems() {
    const script = createDesignScript({
      replies: {
        UpdateProjectDesignSystems: {
          designSystems: [{ dsProjectId: "ds1" }],
        },
      },
    });
    const savedIds = await design.setDesignSystems(
      createScriptedDesignTab(script),
      "p1",
      ["ds1"],
    );

    expect(savedIds).toEqual(["ds1"]);
    expect(
      getCallField(script, "UpdateProjectDesignSystems", "designSystems"),
    ).toEqual([{ dsProjectId: "ds1" }]);
  });

  test("clears design systems when none are passed", async function clearsDesignSystems() {
    const script = createDesignScript({
      replies: { UpdateProjectDesignSystems: { designSystems: [] } },
    });
    const savedIds = await design.setDesignSystems(
      createScriptedDesignTab(script),
      "p1",
      [],
    );

    expect(savedIds).toEqual([]);
    expect(
      getCallField(script, "UpdateProjectDesignSystems", "designSystems"),
    ).toEqual([]);
  });
});

describe("starProject favorite", function describeUnstar() {
  test("removes the star", async function removesTheStar() {
    const script = createDesignScript({ replies: { SetProjectFavorite: {} } });

    await design.starProject(createScriptedDesignTab(script), "p1", false);

    expect(getCallField(script, "SetProjectFavorite", "favorite")).toBe(false);
  });
});
