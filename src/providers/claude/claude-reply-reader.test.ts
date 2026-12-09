import { describe, expect, test } from "vitest";
import { createIdleTab, createPageFramesTab } from "@/browser/idle-tab.ts";
import { claude } from "./claude.ts";

describe("getReplies", () => {
  test("keeps one copy of the assistant text", async () => {
    const page = createPageFramesTab([["ready", "ready"]]);
    const replies = await claude.getReplies(page);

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
    const reply = await claude.waitForReply(page, ["older"], 2_000);

    expect(reply).toBe("ready");
  });
});

describe("waitForReply while Claude writes a code block", () => {
  test("keeps waiting while the Stop button shows, even when the text pauses", async () => {
    // Claude paused after the first lines of a long code block. The text stayed
    // the same for longer than the settle wait, and the Stop button still showed.
    const pageFrames = [
      ["older"],
      ["older", "```json\n[\n  {"],
      ["older", "```json\n[\n  {"],
      ["older", "```json\n[\n  {"],
      ["older", "```json\n[\n  {}\n]\n```"],
    ];
    let frameIndex = 0;
    let isStopButtonShown = true;
    const page = createIdleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "installAnswerWordsReader") {
          return undefined as never;
        }

        if (browserFunction.name == "countVisibleStopButtons") {
          if (isStopButtonShown) return 1 as never;

          return 0 as never;
        }

        const lastFrameIndex = pageFrames.length - 1;
        const pageFrame = pageFrames[Math.min(frameIndex, lastFrameIndex)];

        frameIndex += 1;
        isStopButtonShown = frameIndex < pageFrames.length;

        return (pageFrame ?? []) as never;
      },
    });
    const reply = await claude.waitForReply(page, ["older"], 5_000);

    expect(reply).toBe("```json\n[\n  {}\n]\n```");
  });
});
