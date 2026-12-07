import { describe, expect, test } from "vitest";
import { createPageFramesTab } from "@/providers/chatgpt/idle-tab.ts";
import { getReplies, waitForReply } from "./duck-reply-reader.ts";

describe("getReplies", () => {
  test("keeps one copy of the assistant text", async () => {
    const page = createPageFramesTab([["ready", "ready"]]);
    const replies = await getReplies(page);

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
    const reply = await waitForReply(page, ["older"], 2_000);

    expect(reply).toBe("ready");
  });
});
