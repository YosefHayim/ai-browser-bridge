import { describe, expect, test } from "vitest";
import { idleTab } from "./idle-tab.ts";
import { formatPageThread, readPageThread } from "./page-thread.ts";

describe("readPageThread", () => {
  test("prints the turns the page returned", async () => {
    const page = idleTab({
      async evaluate() {
        const turns = [
          { speaker: "You", text: "paper" },
          { speaker: "ChatGPT", text: "paper" },
        ];

        return turns as never;
      },
    });
    const turns = await readPageThread(page);

    expect(formatPageThread(turns)).toBe(
      "\nYou:\n\npaper\n\nChatGPT:\n\npaper\n",
    );
    expect(formatPageThread([])).toBe("No thread on this page.\n");
  });
});
