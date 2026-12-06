import { describe, expect, test } from "vitest";
import { chooseComposerOption } from "./composer-menu.ts";
import { idleTab } from "./idle-tab.ts";

describe("chooseComposerOption", () => {
  test("waits until the switcher shows the chosen model", async () => {
    const labels: string[] = [];
    const page = idleTab({
      async clickLabel(label) {
        labels.push(label);

        return true;
      },
      async evaluate(browserFunction) {
        if (browserFunction.name == "getMountedComposerChoices") {
          return { model: ["Instant"], reasoning: [] } as never;
        }

        if (browserFunction.name == "readComposerSwitcherLabel") {
          return "Instant" as never;
        }

        return undefined as never;
      },
    });

    await chooseComposerOption(page, "model", "instant");

    expect(labels).toEqual(["Instant"]);
  });
});
