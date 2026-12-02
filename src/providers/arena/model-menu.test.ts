import { describe, expect, test } from "vitest";
import { idleTab } from "@/providers/chatgpt/idle-tab.ts";
import { chooseArenaModel, listedArenaModel } from "./model-menu.ts";

describe("listedArenaModel", () => {
  test("matches the name shown on the page", () => {
    expect(listedArenaModel(["Max", "mimo-v2.6-flash"], "max")).toBe("Max");
    expect(listedArenaModel(["Max"], "missing")).toBeUndefined();
  });
});

describe("chooseArenaModel", () => {
  test("clicks the model the page shows", async () => {
    var clicks = 0;
    const page = idleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "readArenaModelNames") {
          return ["Max", "mimo-v2.6-flash"] as never;
        }

        if (browserFunction.name == "clickArenaModel") {
          clicks += 1;

          return true as never;
        }

        if (browserFunction.name == "readSelectedArenaModel") {
          return "mimo-v2.6-flash" as never;
        }

        return "" as never;
      },
      async clickFirst() {
        return true;
      },
    });

    await chooseArenaModel(page, "mimo-v2.6-flash");

    expect(clicks).toBe(1);
  });

  test("refuses a model the page does not show", async () => {
    const page = idleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "readArenaModelNames") {
          return ["Max"] as never;
        }

        return "" as never;
      },
      async clickFirst() {
        return true;
      },
    });

    await expect(chooseArenaModel(page, "missing")).rejects.toThrow(
      "missing is not a model on this page. Available models: Max.",
    );
  });
});
