import { describe, expect, test } from "vitest";
import {
  createPageFramesTab,
  createPausingAnswerTab,
} from "@/browser/idle-tab.ts";
import { waitForReply } from "./duck-reply-reader.ts";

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

  test("returns the whole answer when it pauses while Stop shows", async () => {
    const page = createPausingAnswerTab('button[aria-label="Stop generating"]');
    const reply = await waitForReply(page, [], 10_000);

    expect(reply).toBe("Part one. Part two.");
  }, 15_000);

  test("an answer still showing Stop at the time limit is an error", async () => {
    const page = createPausingAnswerTab('button[aria-label="Stop generating"]');

    await expect(waitForReply(page, [], 1_500)).rejects.toThrow(
      "The reply was not finished: 9 characters so far.",
    );
  });
});
