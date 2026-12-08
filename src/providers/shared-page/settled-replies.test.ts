import { afterEach, describe, expect, test, vi } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import {
  countVisibleStopButtons,
  waitForSettledReply,
} from "./settled-replies.ts";

interface StopNode {
  isVisible: boolean;
}

// Stands in for the page's document, so the real page function runs here.
function showStopNodes(stopNodes: readonly StopNode[]): void {
  vi.stubGlobal("document", {
    querySelectorAll() {
      return stopNodes.map(function createNode(stopNode) {
        return {
          checkVisibility() {
            return stopNode.isVisible;
          },
        };
      });
    },
  });
}

// A page whose page functions run in this process, one by one.
function createReplyPage() {
  return createIdleTab({
    async evaluate(browserFunction, argument) {
      const isReaderInstall =
        browserFunction.name == "installAnswerWordsReader";

      if (isReaderInstall) return undefined as never;

      return (await browserFunction(argument as never)) as never;
    },
  });
}

function getFinishedReplies(): string[] {
  return ["Done."];
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("countVisibleStopButtons", () => {
  test("counts only the stop buttons the page shows", () => {
    showStopNodes([{ isVisible: false }, { isVisible: true }]);

    expect(countVisibleStopButtons(['button[aria-label="Stop"]'])).toBe(1);
  });

  test("counts nothing when every stop button is hidden", () => {
    showStopNodes([{ isVisible: false }]);

    expect(countVisibleStopButtons(['button[aria-label="Stop"]'])).toBe(0);
  });
});

describe("waitForSettledReply", () => {
  test("finishes when only a hidden Stop button is left on the page", async () => {
    showStopNodes([{ isVisible: false }]);

    const reply = await waitForSettledReply(
      createReplyPage(),
      getFinishedReplies,
      [],
      2_000,
      undefined,
      "Claude",
      undefined,
      ['button[aria-label="Stop"]'],
    );

    expect(reply).toBe("Done.");
  });

  test("keeps waiting while a visible Stop button shows", async () => {
    showStopNodes([{ isVisible: true }]);

    await expect(
      waitForSettledReply(
        createReplyPage(),
        getFinishedReplies,
        [],
        1_500,
        undefined,
        "Claude",
        undefined,
        ['button[aria-label="Stop"]'],
      ),
    ).rejects.toThrow("Timed out waiting for a new Claude reply");
  });
});
