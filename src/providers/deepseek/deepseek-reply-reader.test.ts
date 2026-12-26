import { describe, expect, test } from "vitest";
import { createPageFramesTab } from "@/browser/idle-tab.ts";
import { deepseek } from "./deepseek.ts";

describe("waitForReply", () => {
  test("returns the reply after it stops growing", async () => {
    const page = createPageFramesTab([
      ["older"],
      ["older", "ready"],
      ["older", "ready"],
    ]);
    const reply = await deepseek.waitForReply(page, ["older"], 2_000);

    expect(reply).toBe("ready");
  });
});
