import { describe, expect, test } from "vitest";
import { createIdleTab } from "../../browser/idle-tab.ts";
import { describePageThread, getPageThread } from "./chatgpt-page-thread.ts";

describe("getPageThread", () => {
  test("prints the turns the page returned", async () => {
    const page = createIdleTab({
      async evaluate() {
        const turns = [
          { speaker: "You", text: "paper" },
          { speaker: "ChatGPT", text: "paper" },
        ];

        return turns as never;
      },
    });
    const turns = await getPageThread(page);

    expect(describePageThread(turns)).toBe(
      "\nYou:\n\npaper\n\nChatGPT:\n\npaper\n",
    );
    expect(describePageThread([])).toBe("No thread on this page.\n");
  });
});
