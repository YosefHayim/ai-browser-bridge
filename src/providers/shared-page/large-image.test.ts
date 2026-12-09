import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { ReplyClock } from "@/common/wait-clock.ts";
import { type ReplyReader, waitForImageReply } from "./large-image.ts";

// A clock whose pauses only move its own time forward, so long waits run at once.
function createSteppingClock(): ReplyClock & { elapsed(): number } {
  const start = 1_000_000;
  let current = start;

  return {
    now() {
      return current;
    },
    async pause(milliseconds) {
      current += milliseconds;
    },
    elapsed() {
      return current - start;
    },
  };
}

function createFinishedReplyReader(replies: string[]): ReplyReader {
  return {
    async getReplies() {
      return replies;
    },
    async isAnswerOver() {
      return true;
    },
  };
}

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
  test("fails soon when the answer ends without an image", async () => {
    const page = createImageCountTab([1]);
    const clock = createSteppingClock();
    const replyReader = createFinishedReplyReader([
      "older",
      "I can't make that image.",
    ]);

    await expect(
      waitForImageReply(page, replyReader, ["older"], 1, 1_200_000, clock),
    ).rejects.toThrow(
      "The reply ended without a new image. It said: I can't make that image.",
    );
    expect(clock.elapsed()).toBeLessThan(60_000);
  });

  test("waits on when the answer that looked over was the one before ours", async () => {
    const page = createImageCountTab([...Array(200).fill(1), 2]);
    const clock = createSteppingClock();
    const answerOverReadings = [true, false, false, false, false, false];
    let checkIndex = 0;
    const replyReader: ReplyReader = {
      async getReplies() {
        return ["older", "Here it is."];
      },
      async isAnswerOver() {
        const lastReading = answerOverReadings.length - 1;
        const isOver = answerOverReadings[Math.min(checkIndex, lastReading)];

        checkIndex += 1;

        return isOver ?? false;
      },
    };

    await expect(
      waitForImageReply(page, replyReader, ["older"], 1, 1_200_000, clock),
    ).resolves.toBe("Here it is.");
    expect(clock.elapsed()).toBeGreaterThan(60_000);
  });

  test("keeps waiting when the answer check fails", async () => {
    const page = createImageCountTab([...Array(40).fill(1), 2]);
    const clock = createSteppingClock();
    const replyReader: ReplyReader = {
      async getReplies() {
        return ["older"];
      },
      async isAnswerOver() {
        throw new Error("network down");
      },
    };

    await expect(
      waitForImageReply(page, replyReader, ["older"], 1, 1_200_000, clock),
    ).resolves.toBe("image");
  });

  test("leaves out the quote when the ended reply showed no words", async () => {
    const page = createImageCountTab([1]);
    const clock = createSteppingClock();
    const replyReader = createFinishedReplyReader(["older"]);
    const waiting = waitForImageReply(
      page,
      replyReader,
      ["older"],
      1,
      1_200_000,
      clock,
    );

    await expect(waiting).rejects.toThrow(
      "The reply ended without a new image.",
    );
    await expect(waiting).rejects.not.toThrow("It said");
  });

  test("keeps an image painted a moment after the answer ended", async () => {
    const page = createImageCountTab([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2]);
    const clock = createSteppingClock();
    const replyReader = createFinishedReplyReader(["older", "Here it is."]);

    await expect(
      waitForImageReply(page, replyReader, ["older"], 1, 1_200_000, clock),
    ).resolves.toBe("Here it is.");
  });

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

  test("throws with the wait time and the page address when no new image shows", async () => {
    const page = createImageCountTab([1]);
    const replyReader = createReplyReader(["older", "Thinking"]);

    await expect(
      waitForImageReply(page, replyReader, ["older"], 1, 100),
    ).rejects.toThrow(
      "No new image showed within 1 second. The site may still be drawing it at https://chatgpt.com/. Do not send the prompt again",
    );
  });
});
