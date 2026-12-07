import { describe, expect, test } from "vitest";
import { createIdleTab } from "../../browser/idle-tab.ts";
import { chooseAskTools } from "./chatgpt-composer-tools.ts";

describe("chooseAskTools", () => {
  test("chooses Web search, Create image, and Deep research", async () => {
    const labels: string[] = [];
    const page = createIdleTab({
      async clickFirst() {
        return true;
      },
      async evaluate(browserFunction, argument) {
        const functionName = browserFunction.name;

        if (
          functionName == "clickPlusMenuTool" &&
          typeof argument == "string"
        ) {
          labels.push(argument);

          return "clicked" as never;
        }

        return "shown" as never;
      },
    });

    await chooseAskTools(page, {
      search: true,
      image: true,
      research: true,
    });

    expect(labels).toEqual(["Web search", "Create image", "Deep research"]);
  });

  test("stops when the plus menu row is missing", async () => {
    const page = createIdleTab({
      async clickFirst() {
        return true;
      },
    });

    await expect(
      chooseAskTools(page, {
        search: true,
        image: false,
        research: false,
      }),
    ).rejects.toThrow("Could not choose Web search");
  });
});
