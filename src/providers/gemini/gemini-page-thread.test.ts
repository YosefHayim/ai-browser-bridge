import { describe, expect, test } from "vitest";
import { describePageThread } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { createIdleTab } from "@/providers/chatgpt/idle-tab.ts";
import { gemini } from "./gemini.ts";

describe("getPageThread", () => {
  test("prints the speaker and the collapsed text", async () => {
    const page = createIdleTab({
      async evaluate() {
        const turns = [
          { speaker: "You", text: "Hello\n  there" },
          { speaker: "Gemini", text: "ready" },
        ];

        return turns as never;
      },
    });
    const turns = await gemini.getThread(page);

    expect(describePageThread(turns)).toBe(
      "\nYou:\n\nHello there\n\nGemini:\n\nready\n",
    );
  });
});
