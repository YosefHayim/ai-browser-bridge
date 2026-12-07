import { describe, expect, test } from "vitest";
import { createIdleTab } from "../../browser/idle-tab.ts";
import { chooseComposerOption, modelChoiceSelector } from "./composer-menu.ts";

describe("chooseComposerOption", () => {
  test("waits until the switcher shows the chosen model", async () => {
    const clicked: unknown[] = [];
    const page = createIdleTab({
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

        if (browserFunction.name == "clickListedModel") {
          clicked.push(argument);

          return true as never;
        }

        if (browserFunction.name == "getControlLabel") {
          return "Instant" as never;
        }

        return undefined as never;
      },
    });

    await chooseComposerOption(page, "model", "instant");

    expect(clicked).toEqual([
      { choiceSelector: modelChoiceSelector, choiceName: "Instant" },
    ]);
  });
});
