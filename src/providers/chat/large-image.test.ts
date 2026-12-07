import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/providers/chatgpt/idle-tab.ts";
import { waitForImageReply } from "./large-image.ts";

function createImageCountTab(imageCounts: number[]) {
  let countIndex = 0;

  return createIdleTab({
    async evaluate() {
      const lastCountIndex = imageCounts.length - 1;
      const imageCount = imageCounts[Math.min(countIndex, lastCountIndex)];

      countIndex += 1;

      return (imageCount ?? 0) as never;
    },
  });
}

function createReplyReader(replies: string[]) {
  return {
    async getReplies() {
      return replies;
    },
  };
}

describe("waitForImageReply", () => {
  test("waits for a new image, then returns its words and skips status lines", async () => {
    const page = createImageCountTab([1, 1, 2]);
    const replyReader = createReplyReader([
      "older",
      "Thinking",
      "Here is the dot.",
    ]);

    await expect(
      waitForImageReply(page, replyReader, ["older"], 1, 5_000),
    ).resolves.toBe("Here is the dot.");
  });

  test("returns image when the new image came with no new words", async () => {
    const page = createImageCountTab([2]);
    const replyReader = createReplyReader(["older", "Thinking"]);

    await expect(
      waitForImageReply(page, replyReader, ["older"], 1, 5_000),
    ).resolves.toBe("image");
  });

  test("throws when no new image shows before the timeout", async () => {
    const page = createImageCountTab([1]);
    const replyReader = createReplyReader(["older", "Thinking"]);

    await expect(
      waitForImageReply(page, replyReader, ["older"], 1, 100),
    ).rejects.toThrow("The page did not show a new image.");
  });
});
