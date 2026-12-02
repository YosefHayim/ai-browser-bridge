import { describe, expect, test } from "vitest";
import { idleTab } from "@/providers/chatgpt/idle-tab.ts";
import { formatPageThread } from "@/providers/chatgpt/page-thread.ts";
import { readPageThread } from "./page-thread.ts";

describe("readPageThread", () => {
  test("prints the speaker and the collapsed text", async () => {
    const page = idleTab({
      async evaluate() {
        const turns = [
          { speaker: "You", text: "Hello\n  there" },
          { speaker: "Perplexity", text: "ready" },
        ];

        return turns as never;
      },
    });
    const turns = await readPageThread(page);

    expect(formatPageThread(turns)).toBe(
      "\nYou:\n\nHello there\n\nPerplexity:\n\nready\n",
    );
  });
});
