import { describe, expect, test } from "vitest";
import { createPageFramesTab } from "@/providers/chatgpt/idle-tab.ts";
import { perplexity } from "./perplexity.ts";

describe("getReplies", () => {
  test("keeps one copy of the assistant text", async () => {
    const page = createPageFramesTab([["ready", "ready"]]);
    const replies = await perplexity.getReplies(page);

    expect(replies).toEqual(["ready"]);
  });
});

describe("waitForReply", () => {
  test("returns the reply after it stops growing", async () => {
    const page = createPageFramesTab([
      ["older"],
      ["older", "ready"],
      ["older", "ready"],
    ]);
    const reply = await perplexity.waitForReply(page, ["older"], 2_000);

    expect(reply).toBe("ready");
  });
});
