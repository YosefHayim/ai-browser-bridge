import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import {
  pickListedMenuName,
  pickMenuNames,
} from "@/providers/shared-page/browser-chat.ts";
import { chooseArenaModel } from "./model-menu.ts";

describe("pickListedMenuName", () => {
  test("matches the name shown on the page", () => {
    expect(pickListedMenuName(["Max", "mimo-v2.6-flash"], "max")).toBe("Max");
    expect(pickListedMenuName(["Max"], "missing")).toBeUndefined();
  });

  test("a short name picks the only model whose name starts with it", () => {
    const claudeModels = ["Fable 5.2", "Opus 5.5", "Sonnet 5.5", "Haiku 5.5"];

    expect(pickListedMenuName(claudeModels, "Sonnet")).toBe("Sonnet 5.5");
    expect(pickListedMenuName(claudeModels, "son")).toBeUndefined();
  });

  test("a short name that fits two models picks neither", () => {
    expect(
      pickListedMenuName(["Sonnet 5.5", "Sonnet 4.6"], "Sonnet"),
    ).toBeUndefined();
  });

  test("a short name of a locked model still reads as locked", () => {
    expect(pickListedMenuName(["Opus 5.5 (locked)"], "Opus")).toBe(
      "Opus 5.5 (locked)",
    );
  });
});

describe("pickMenuNames", () => {
  test("lists only models, not the menu's Effort and More models rows", () => {
    const menuRows = ["Opus 5.5", "Sonnet 5.5", "Effort", "More models"];

    expect(pickMenuNames(menuRows)).toEqual(["Opus 5.5", "Sonnet 5.5"]);
  });
});

describe("chooseArenaModel", () => {
  test("clears the earlier picks, then clicks the model the page shows", async () => {
    const pageSteps: string[] = [];
    let isModelListOpen = false;
    const page = createIdleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "getArenaModelNames") {
          return ["Max", "mimo-v2.6-flash"] as never;
        }

        if (browserFunction.name == "clickDeselectAllModels") {
          pageSteps.push("deselect all");

          return true as never;
        }

        if (browserFunction.name == "clickArenaModel") {
          pageSteps.push("click model");

          return true as never;
        }

        if (browserFunction.name == "getControlLabel") {
          return "mimo-v2.6-flash" as never;
        }

        return "" as never;
      },
      async clickFirst() {
        isModelListOpen = true;

        return true;
      },
      async pressEscape() {
        isModelListOpen = false;
      },
      async count() {
        if (isModelListOpen) {
          return 1;
        }

        return 0;
      },
    });

    await chooseArenaModel(page, "mimo-v2.6-flash");

    expect(pageSteps).toEqual(["deselect all", "click model"]);
  });

  test("refuses a model the page does not show", async () => {
    let isModelListOpen = false;
    const page = createIdleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "getArenaModelNames") {
          return ["Max"] as never;
        }

        return "" as never;
      },
      async clickFirst() {
        isModelListOpen = true;

        return true;
      },
      async pressEscape() {
        isModelListOpen = false;
      },
      async count() {
        if (isModelListOpen) {
          return 1;
        }

        return 0;
      },
    });

    await expect(chooseArenaModel(page, "missing")).rejects.toThrow(
      "Could not choose missing on this Arena page. Available models: Max.",
    );
  });
});
