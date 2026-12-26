// Checks the catalog and picking a model and effort.

import { describe, expect, test } from "vitest";
import { design } from "@/providers/design/design.ts";
import {
  createDesignScript,
  createScriptedDesignTab,
  expectMissingOrganization,
  HOME_COMPOSER,
} from "@/providers/design/fake-design-tab.ts";

const MODEL_CONTROL = '[data-testid="model-selector-button"]';

describe("getCatalog", function describeGetCatalog() {
  test("returns templates, models, and design systems", async function returnsCatalog() {
    const script = createDesignScript({
      replies: {
        GetMe: {
          modelPresets: [
            {
              id: "claude-opus",
              label: "Opus",
              description: "Strong",
              effortOptions: [{ id: "high", name: "High" }],
            },
          ],
          defaultModelId: "claude-opus",
        },
        ListProjects: {
          items: [
            {
              projectId: "ds1",
              name: "Brand",
              type: "PROJECT_TYPE_DESIGN_SYSTEM",
            },
          ],
          cursor: "",
        },
        GetOrgSettings: { defaultDesignSystemProjectUuid: "ds1" },
      },
    });
    const catalog = await design.getCatalog(createScriptedDesignTab(script));

    expect(catalog.templates).toContain("Slides");
    expect(catalog.models).toEqual([
      {
        id: "claude-opus",
        label: "Opus",
        description: "Strong",
        efforts: ["High"],
        isDefault: true,
      },
    ]);
    expect(catalog.designSystems).toEqual([
      { id: "ds1", name: "Brand", isOrgDefault: true },
    ]);
  });

  test("throws without an organization", async function throwsWithoutOrganization() {
    const script = createDesignScript({ organizationUuid: null });

    await expectMissingOrganization(() =>
      design.getCatalog(createScriptedDesignTab(script)),
    );
  });
});

describe("chooseModel", function describeChooseModel() {
  test("picks a model and an effort", async function picksModelAndEffort() {
    const script = createDesignScript({
      present: [HOME_COMPOSER, MODEL_CONTROL],
      menuLabels: ["Opus 4.5", "Sonnet 4.5", "High"],
      modelLabel: "Opus 4.5 · High",
    });
    const shown = await design.chooseModel(
      createScriptedDesignTab(script),
      "Opus",
      "High",
    );

    expect(shown).toBe("Opus 4.5 · High");
    expect(script.clicked).toEqual([MODEL_CONTROL]);
    expect(script.clickedLabels).toEqual(["Opus 4.5", "Effort", "High"]);
  });

  test("throws when the model control is missing", async function throwsWhenModelMissing() {
    const script = createDesignScript();

    await expect(
      design.chooseModel(createScriptedDesignTab(script), "Opus"),
    ).rejects.toThrow("model control");
  });
});
