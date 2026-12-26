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

// The Stop button is gone on the first check and back on every later one.
function showStopButtonComingBack(): void {
  let stopCheckCount = 0;

  vi.stubGlobal("document", {
    querySelectorAll() {
      stopCheckCount += 1;

      const isStopShown = stopCheckCount > 1;

      return [
        {
          checkVisibility() {
            return isStopShown;
          },
        },
      ];
    },
  });
}

// A page whose page functions run in this process, one by one.
function createReplyPage() {
  return createIdleTab({
    async evaluate(browserFunction, argument) {
      const isReaderInstall =
        browserFunction.name == "installAnswerWordsReader";

      if (isReaderInstall) {
        return undefined as never;
      }

      return (await browserFunction(argument as never)) as never;
    },
  });
}

function getFinishedReplies(): string[] {
  return ["Done."];
}

// The page pauses after its first part with no Stop button, then writes more.
function createPausingReplies(): () => string[] {
  const shownReplies = [["Part one."], ["Part one."], ["Part one. Part two."]];
  let readCount = 0;

  return function getPausingReplies(): string[] {
    const lastIndex = shownReplies.length - 1;
    const shownReply = shownReplies[Math.min(readCount, lastIndex)] ?? [];

    readCount += 1;

    return shownReply;
  };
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

  test("returns a new reply that says the same as the one before it", async () => {
    showStopNodes([]);

    const reply = await waitForSettledReply(
      createReplyPage(),
      function getEqualReplies() {
        return ["AGREED", "AGREED"];
      },
      ["AGREED"],
      3_000,
      undefined,
      "Arena",
    );

    expect(reply).toBe("AGREED");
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
    ).rejects.toThrow(
      "Timed out waiting for a new Claude reply after 1500ms. The reply was not finished: 5 characters so far.",
    );
  });

  test("keeps waiting when the reply grows again after it looked finished", async () => {
    showStopNodes([]);

    const reply = await waitForSettledReply(
      createReplyPage(),
      createPausingReplies(),
      [],
      10_000,
      undefined,
      "Gemini",
      undefined,
      ['button[aria-label="Stop response"]'],
    );

    expect(reply).toBe("Part one. Part two.");
  }, 15_000);

  test("keeps waiting when the Stop button comes back during the recheck", async () => {
    showStopButtonComingBack();

    await expect(
      waitForSettledReply(
        createReplyPage(),
        getFinishedReplies,
        [],
        3_000,
        undefined,
        "Grok",
        undefined,
        ['button[aria-label="Stop"]'],
      ),
    ).rejects.toThrow("The reply was not finished: 5 characters so far.");
  }, 15_000);
});
