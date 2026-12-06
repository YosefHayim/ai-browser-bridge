import { describe, expect, test } from "vitest";
import { describePageThread } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { idleTab } from "@/providers/chatgpt/idle-tab.ts";
import { getPageThread } from "./perplexity-page-thread.ts";

describe("getPageThread", () => {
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
    const turns = await getPageThread(page);

    expect(describePageThread(turns)).toBe(
      "\nYou:\n\nHello there\n\nPerplexity:\n\nready\n",
    );
  });
});
