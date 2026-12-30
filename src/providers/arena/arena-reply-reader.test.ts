import { describe, expect, test } from "vitest";
import { createIdleTab, createPausingAnswerTab } from "@/browser/idle-tab.ts";
import { arena } from "./arena-provider.ts";
import { waitForReply } from "./arena-reply-reader.ts";

interface ArenaPagePlayback {
  replyFrames: string[][];
  failureFrames: (string | null)[];
}

function createArenaTab(playback: ArenaPagePlayback) {
  let replyIndex = 0;
  let failureIndex = 0;

  return createIdleTab({
    async evaluate(browserFunction: (...pageArguments: never) => unknown) {
      const isFailureQuestion = browserFunction.name == "getArenaFailure";

      if (isFailureQuestion) {
        const lastFailureIndex = playback.failureFrames.length - 1;
        const failure =
          playback.failureFrames[Math.min(failureIndex, lastFailureIndex)];

        failureIndex += 1;

        return (failure ?? null) as never;
      }

      const lastReplyIndex = playback.replyFrames.length - 1;
      const replies =
        playback.replyFrames[Math.min(replyIndex, lastReplyIndex)];

      replyIndex += 1;

      return (replies ?? []) as never;
    },
  });
}

describe("waitForReply", () => {
  test("returns the reply after it stops growing", async () => {
    const page = createArenaTab({
      replyFrames: [["older"], ["older", "ready"], ["older", "ready"]],
      failureFrames: [null],
    });
    const reply = await waitForReply(page, ["older"], 2_000);

    expect(reply).toBe("ready");
  });

  test("stops with Arena's message when the answer fails", async () => {
    const failure = "Something went wrong while generating the response.";
    const page = createArenaTab({
      replyFrames: [["older"]],
      failureFrames: [null, failure],
    });

    await expect(waitForReply(page, ["older"], 2_000)).rejects.toThrow(
      `Arena failed: ${failure}`,
    );
  });

  test("ignores a failure that was on the page before the ask", async () => {
    const failure = "Something went wrong while generating the response.";
    const page = createArenaTab({
      replyFrames: [
        ["older"],
        ["older"],
        ["older", "ready"],
        ["older", "ready"],
      ],
      failureFrames: [failure],
    });
    const reply = await waitForReply(page, ["older"], 2_000);

    expect(reply).toBe("ready");
  });

  test("stops at a failure shown right after sending", async () => {
    const failure = "Something went wrong while generating the response.";
    const page = createArenaTab({
      replyFrames: [["older"]],
      failureFrames: [null, failure],
    });
    const failureBeforeSend = await arena.getFailure(page);

    await expect(
      waitForReply(page, ["older"], 2_000, undefined, failureBeforeSend),
    ).rejects.toThrow(`Arena failed: ${failure}`);
  });

  test("returns the whole answer when it pauses while Stop shows", async () => {
    const page = createPausingAnswerTab('button[aria-label="Stop generation"]');
    const reply = await waitForReply(page, [], 10_000);

    expect(reply).toBe("Part one. Part two.");
  }, 15_000);

  test("an answer still showing Stop at the time limit is an error", async () => {
    const page = createPausingAnswerTab('button[aria-label="Stop generation"]');

    await expect(waitForReply(page, [], 1_500)).rejects.toThrow(
      "The reply was not finished: 9 characters so far.",
    );
  });
});
