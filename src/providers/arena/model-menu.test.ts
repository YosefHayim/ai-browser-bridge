import { describe, expect, test } from "vitest";
import { pickListedMenuName } from "@/providers/chat/browser-chat.ts";
import { createIdleTab } from "@/providers/chatgpt/idle-tab.ts";
import { chooseArenaModel } from "./model-menu.ts";

describe("pickListedMenuName", () => {
  test("matches the name shown on the page", () => {
    expect(pickListedMenuName(["Max", "mimo-v2.6-flash"], "max")).toBe("Max");
    expect(pickListedMenuName(["Max"], "missing")).toBeUndefined();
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
        if (isModelListOpen) return 1;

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
        if (isModelListOpen) return 1;

        return 0;
      },
    });

    await expect(chooseArenaModel(page, "missing")).rejects.toThrow(
      "Could not choose missing on this Arena page. Available models: Max.",
    );
  });
});
