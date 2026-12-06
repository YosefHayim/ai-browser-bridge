import { describe, expect, test } from "vitest";
import { chooseComposerOption, modelChoiceSelector } from "./composer-menu.ts";
import { createIdleTab } from "./idle-tab.ts";

describe("chooseComposerOption", () => {
  test("waits until the switcher shows the chosen model", async () => {
    const labels: string[] = [];
    const page = createIdleTab({
      async clickLabel(label) {
        labels.push(label);

        return true;
      },
      async evaluate(browserFunction, argument) {
        if (
          browserFunction.name == "getListedModelNames" &&
          argument == modelChoiceSelector
        ) {
          return ["Instant"] as never;
        }

        if (browserFunction.name == "getListedModelNames") {
          return [] as never;
        }

        if (browserFunction.name == "getComposerSwitcherLabel") {
          return "Instant" as never;
        }

        return undefined as never;
      },
    });

    await chooseComposerOption(page, "model", "instant");

    expect(labels).toEqual(["Instant"]);
  });
});
