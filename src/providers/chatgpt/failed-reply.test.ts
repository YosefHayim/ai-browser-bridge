import { describe, expect, test } from "vitest";
import { createIdleTab } from "../../browser/idle-tab.ts";
import {
  clickFailedReplyRetry,
  describeFailedReply,
  getFailedReply,
  markShownFailedReplies,
  refuseFailedReply,
} from "./failed-reply.ts";

const conversationUrl =
  "https://chatgpt.com/c/6a1f0c3e-1b2c-4d5e-8f90-123456789abc";

// Every page read gets the same answer: a banner, a click step, or null.
function createBannerTab(shownOnPage: unknown) {
  return createIdleTab({
    url() {
      return conversationUrl;
    },
    async evaluate() {
      return shownOnPage as never;
    },
  });
}

// Counts each Retry click and keeps the mark each page call was given.
function createRetryTab(clickStep: string, isAlertStillShown: boolean) {
  const clickMarks: unknown[] = [];
  const alertMarks: unknown[] = [];
  const page = createIdleTab({
    async evaluate(browserFunction, argument) {
      if (browserFunction.name == "clickRetryOnFailedReply") {
        clickMarks.push(argument);

        return clickStep as never;
      }

      alertMarks.push(argument);

      return isAlertStillShown as never;
    },
  });

  return { page, clickMarks, alertMarks };
}

describe("getFailedReply", () => {
  test("returns null when the page shows no failed reply", async () => {
    await expect(
      getFailedReply(createBannerTab(null), false),
    ).resolves.toBeNull();
  });

  test("removes terminal controls from the page message", async () => {
    const page = createBannerTab({
      message:
        "\u001b[2JNo response from ChatGPT.\u0007 Check your connection.",
      prompt: "Hi",
      hasAnswerAfterPrompt: true,
    });

    await expect(getFailedReply(page, true)).resolves.toEqual({
      message: "[2JNo response from ChatGPT. Check your connection.",
      prompt: "Hi",
      hasAnswerAfterPrompt: true,
    });
  });

  test("cuts a long page message to 300 characters", async () => {
    const page = createBannerTab({
      message: "a".repeat(10_000),
      prompt: "Hi",
      hasAnswerAfterPrompt: false,
    });
    const failedReply = await getFailedReply(page, false);

    expect(failedReply?.message).toBe("a".repeat(300));
  });

  test("gives a plain message when the banner has no words", async () => {
    const page = createBannerTab({
      message: "  ",
      prompt: "Hi",
      hasAnswerAfterPrompt: false,
    });
    const failedReply = await getFailedReply(page, false);

    expect(failedReply?.message).toBe("ChatGPT could not finish the reply.");
  });

  test("refuses a banner whose message is not words", async () => {
    const page = createBannerTab({
      message: 42,
      prompt: "Hi",
      hasAnswerAfterPrompt: false,
    });

    await expect(getFailedReply(page, false)).rejects.toThrow(
      "ChatGPT showed a failed reply the bridge could not read.",
    );
  });

  test("refuses a banner that does not say whether ChatGPT wrote words", async () => {
    const page = createBannerTab({ message: "No response.", prompt: "Hi" });

    await expect(getFailedReply(page, false)).rejects.toThrow(
      "ChatGPT showed a failed reply the bridge could not read.",
    );
  });

  test("passes whether shown alerts are skipped to the page", async () => {
    const skipFlags: unknown[] = [];
    const page = createIdleTab({
      async evaluate(_browserFunction, argument) {
        skipFlags.push(argument);

        return null as never;
      },
    });

    await getFailedReply(page, true);
    await getFailedReply(page, false);

    expect(skipFlags).toEqual([true, false]);
  });

  test("returns null while the page navigates and throws other page errors", async () => {
    const navigatingPage = createIdleTab({
      async evaluate() {
        throw new Error("page.evaluate: Execution context was destroyed");
      },
    });
    const brokenPage = createIdleTab({
      async evaluate() {
        throw new Error("Target page, context or browser has been closed");
      },
    });

    await expect(getFailedReply(navigatingPage, false)).resolves.toBeNull();
    await expect(getFailedReply(brokenPage, false)).rejects.toThrow(
      "Target page, context or browser has been closed",
    );
  });
});

describe("describeFailedReply", () => {
  test("names the retry command when the address has a conversation", () => {
    expect(describeFailedReply("No response.", conversationUrl)).toBe(
      'ChatGPT failed to reply: No response. Run "bridge retry 6a1f0c3e-1b2c-4d5e-8f90-123456789abc" to try again.',
    );
    expect(describeFailedReply("No response.", "https://chatgpt.com/")).toBe(
      "ChatGPT failed to reply: No response.",
    );
  });

  test("leaves out the retry command for an id that is not a whole ChatGPT id", () => {
    const oddUrl = "https://chatgpt.com/c/abc%22%3Becho";

    expect(describeFailedReply("No response.", oddUrl)).toBe(
      "ChatGPT failed to reply: No response.",
    );
  });

  test("leaves out the retry command when the id is only in the query or hash", () => {
    const queryUrl =
      "https://chatgpt.com/?q=/c/6a1f0c3e-1b2c-4d5e-8f90-123456789abc";
    const hashUrl =
      "https://chatgpt.com/#/c/6a1f0c3e-1b2c-4d5e-8f90-123456789abc";

    expect(describeFailedReply("No response.", queryUrl)).toBe(
      "ChatGPT failed to reply: No response.",
    );
    expect(describeFailedReply("No response.", hashUrl)).toBe(
      "ChatGPT failed to reply: No response.",
    );
  });
});

describe("refuseFailedReply", () => {
  test("throws the page message and passes a page without one", async () => {
    const failedPage = createBannerTab({
      message: "No response from ChatGPT.",
      prompt: "Hi",
      hasAnswerAfterPrompt: false,
    });

    await expect(refuseFailedReply(failedPage)).rejects.toThrow(
      "ChatGPT failed to reply: No response from ChatGPT.",
    );
    await expect(refuseFailedReply(createBannerTab(null))).resolves.toBe(
      undefined,
    );
  });
});

describe("markShownFailedReplies", () => {
  test("marks nothing while the page navigates and throws other page errors", async () => {
    const navigatingPage = createIdleTab({
      async evaluate() {
        throw new Error("page.evaluate: Execution context was destroyed");
      },
    });
    const brokenPage = createIdleTab({
      async evaluate() {
        throw new Error("Target page, context or browser has been closed");
      },
    });

    await expect(markShownFailedReplies(navigatingPage)).resolves.toBe(
      undefined,
    );
    await expect(markShownFailedReplies(brokenPage)).rejects.toThrow(
      "Target page, context or browser has been closed",
    );
  });
});

describe("clickFailedReplyRetry", () => {
  test("says when there is no failed reply with a Retry button, after one click try", async () => {
    const noBanner = createRetryTab("missing-banner", true);

    await expect(
      clickFailedReplyRetry(noBanner.page, Date.now() + 5_000),
    ).rejects.toThrow("This conversation has no failed reply to retry.");
    expect(noBanner.clickMarks).toHaveLength(1);
    expect(noBanner.alertMarks).toEqual([]);
  });

  test("returns once the page drops the retried error, checking the mark it set", async () => {
    const retryTab = createRetryTab("clicked", false);

    await clickFailedReplyRetry(retryTab.page, Date.now() + 5_000);

    const clickMark = retryTab.clickMarks[0];

    expect(retryTab.clickMarks).toHaveLength(1);
    expect(typeof clickMark).toBe("string");
    expect(String(clickMark).length).toBeGreaterThan(20);
    expect(retryTab.alertMarks).toEqual([clickMark]);
  });

  test("uses a new mark for each retry", async () => {
    const retryTab = createRetryTab("clicked", false);

    await clickFailedReplyRetry(retryTab.page, Date.now() + 5_000);
    await clickFailedReplyRetry(retryTab.page, Date.now() + 5_000);

    expect(retryTab.clickMarks[0]).not.toBe(retryTab.clickMarks[1]);
  });

  test("stops at the retry deadline when the error stays, without clicking again", async () => {
    const retryTab = createRetryTab("clicked", true);
    const startedAt = Date.now();

    await expect(
      clickFailedReplyRetry(retryTab.page, startedAt + 600),
    ).rejects.toThrow(
      "Clicked Retry, but ChatGPT still shows the error. Check the tab before retrying again.",
    );

    const waitedMilliseconds = Date.now() - startedAt;

    expect(waitedMilliseconds).toBeGreaterThanOrEqual(500);
    expect(waitedMilliseconds).toBeLessThan(3_000);
    expect(retryTab.clickMarks).toHaveLength(1);
  });
});
