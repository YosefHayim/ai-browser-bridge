import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import { describePageThread } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { perplexity } from "./perplexity.ts";

describe("getPageThread", () => {
  test("prints the speaker and the text with its line breaks", async () => {
    const page = createIdleTab({
      async evaluate() {
        const turns = [
          { speaker: "You", text: "Hello   \n\n\n\n- there" },
          { speaker: "Perplexity", text: "ready" },
        ];

        return turns as never;
      },
    });
    const turns = await perplexity.getThread(page);

    expect(describePageThread(turns)).toBe(
      "\nYou:\n\nHello\n\n- there\n\nPerplexity:\n\nready\n",
    );
  });
});
