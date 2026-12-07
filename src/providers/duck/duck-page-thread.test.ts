import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import { describePageThread } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { getPageThread } from "./duck-page-thread.ts";

describe("getPageThread", () => {
  test("prints the speaker and the collapsed text", async () => {
    const page = createIdleTab({
      async evaluate() {
        const turns = [
          { speaker: "You", text: "Hello\n  there" },
          { speaker: "Duck.ai", text: "ready" },
        ];

        return turns as never;
      },
    });
    const turns = await getPageThread(page);

    expect(describePageThread(turns)).toBe(
      "\nYou:\n\nHello there\n\nDuck.ai:\n\nready\n",
    );
  });
});
