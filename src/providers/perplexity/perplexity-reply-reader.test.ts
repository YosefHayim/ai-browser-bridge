import { describe, expect, test } from "vitest";
import { createPageFramesTab } from "@/browser/idle-tab.ts";
import { perplexity } from "./perplexity.ts";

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
