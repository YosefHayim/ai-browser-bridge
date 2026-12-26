// Checks sharing a project and refusing unknown share words.

import { describe, expect, test } from "vitest";
import { design } from "@/providers/design/design.ts";
import {
  createDesignScript,
  createScriptedDesignTab,
  getCallField,
  PROJECT_URL,
} from "@/providers/design/fake-design-tab.ts";

describe("shareProject", function describeShareProject() {
  test("shares the project with the workspace", async function sharesWithWorkspace() {
    const script = createDesignScript({
      replies: {
        UpdateSharing: {
          sharing: {
            scope: "SCOPE_ORG",
            linkPermission: "LINK_PERMISSION_EDIT",
          },
        },
      },
    });
    const link = await design.shareProject(
      createScriptedDesignTab(script),
      "p1",
      "workspace",
      "edit",
    );

    expect(link).toEqual({
      url: PROJECT_URL,
      access: "workspace",
      permission: "edit",
    });
    expect(getCallField(script, "UpdateSharing", "scope")).toBe("SCOPE_ORG");
    expect(getCallField(script, "UpdateSharing", "linkPermission")).toBe(
      "LINK_PERMISSION_EDIT",
    );
  });

  test("throws for an unknown access", async function throwsForUnknownAccess() {
    const script = createDesignScript();

    await expect(
      design.shareProject(
        createScriptedDesignTab(script),
        "p1",
        "public",
        "view",
      ),
    ).rejects.toThrow("unknown share access");
    expect(script.serviceCalls).toEqual([]);
  });

  test("throws for an unknown permission", async function throwsForUnknownPermission() {
    const script = createDesignScript();

    await expect(
      design.shareProject(
        createScriptedDesignTab(script),
        "p1",
        "private",
        "owner",
      ),
    ).rejects.toThrow("unknown share permission");
    expect(script.serviceCalls).toEqual([]);
  });
});
