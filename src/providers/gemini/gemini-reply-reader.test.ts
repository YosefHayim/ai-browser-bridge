import { describe, expect, test } from "vitest";
import { ScriptedPage } from "@/providers/chatgpt/scripted-page.ts";
import { gemini } from "./gemini.ts";

describe("getReplies", () => {
  test("keeps one copy of the assistant text", async () => {
    const page = new ScriptedPage([["ready", "ready"]]);
    const replies = await gemini.getReplies(page);

    expect(replies).toEqual(["ready"]);
  });
});

describe("waitForReply", () => {
  test("returns the reply after it stops growing", async () => {
    const page = new ScriptedPage([
      ["older"],
      ["older", "ready"],
      ["older", "ready"],
    ]);
    const reply = await gemini.waitForReply(page, ["older"], 2_000);

    expect(reply).toBe("ready");
  });
});
