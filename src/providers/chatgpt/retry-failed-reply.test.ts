import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { createIdleTab } from "../../browser/idle-tab.ts";
import { retryFailedReply } from "./retry-failed-reply.ts";

const conversationUrl =
  "https://chatgpt.com/c/6a1f0c3e-1b2c-4d5e-8f90-123456789abc";
const pageMessage = "No response from ChatGPT. Check your connection.";

interface FailedChat {
  repliesBeforeRetry: string[];
  hasAnswerAfterPrompt: boolean;
  repliesAfterRetry: string[];
  // How many reply reads after the click still show the old words.
  unchangedReadsAfterRetry: number;
}

// Shows a failed reply until Retry is clicked, then the replies after the retry.
function createFailedChatTab(failedChat: FailedChat): ChromeTab {
  let isRetried = false;
  let readsAfterRetry = 0;

  return createIdleTab({
    url() {
      return conversationUrl;
    },
    async evaluate(browserFunction) {
      switch (browserFunction.name) {
        case "clickRetryOnFailedReply":
          isRetried = true;
          return "clicked" as never;
        case "hasRetriedAlert":
          return false as never;
        case "getFailedReplyBanner":
          if (isRetried) {
            return null as never;
          }

          return {
            message: pageMessage,
            prompt: "second prompt",
            hasAnswerAfterPrompt: failedChat.hasAnswerAfterPrompt,
          } as never;
        default: {
          if (isRetried == false) {
            return failedChat.repliesBeforeRetry as never;
          }

          readsAfterRetry += 1;

          const isPageUnchanged =
            readsAfterRetry <= failedChat.unchangedReadsAfterRetry;

          if (isPageUnchanged) {
            return failedChat.repliesBeforeRetry as never;
          }

          return failedChat.repliesAfterRetry as never;
        }
      }
    },
  });
}

describe("retryFailedReply", () => {
  test("returns the answer that replaces a cut-off answer", async () => {
    const page = createFailedChatTab({
      repliesBeforeRetry: ["first answer", "cut of"],
      hasAnswerAfterPrompt: true,
      repliesAfterRetry: ["first answer", "whole answer"],
      unchangedReadsAfterRetry: 0,
    });

    const chatReply = await retryFailedReply(page, 5_000);

    expect(chatReply).toEqual({
      provider: "chatgpt",
      reply: "whole answer",
      conversationUrl,
    });
  });

  test("waits past the cut-off words when the page is slow to replace them", async () => {
    const page = createFailedChatTab({
      repliesBeforeRetry: ["first answer", "cut of"],
      hasAnswerAfterPrompt: true,
      repliesAfterRetry: ["first answer", "whole answer"],
      unchangedReadsAfterRetry: 3,
    });

    const chatReply = await retryFailedReply(page, 5_000);

    expect(chatReply.reply).toBe("whole answer");
  });

  test("returns the answer ChatGPT adds after a cut-off answer", async () => {
    const page = createFailedChatTab({
      repliesBeforeRetry: ["first answer", "cut of"],
      hasAnswerAfterPrompt: true,
      repliesAfterRetry: ["first answer", "cut of", "whole answer"],
      unchangedReadsAfterRetry: 0,
    });

    const chatReply = await retryFailedReply(page, 5_000);

    expect(chatReply.reply).toBe("whole answer");
  });

  test("returns the first answer when the failed reply had no words", async () => {
    const page = createFailedChatTab({
      repliesBeforeRetry: ["first answer"],
      hasAnswerAfterPrompt: false,
      repliesAfterRetry: ["first answer", "whole answer"],
      unchangedReadsAfterRetry: 0,
    });

    const chatReply = await retryFailedReply(page, 5_000);

    expect(chatReply.reply).toBe("whole answer");
  });

  test("returns the answer when a failed first reply was read from another block", async () => {
    const page = createFailedChatTab({
      repliesBeforeRetry: ["ChatGPT said: No response. Retry"],
      hasAnswerAfterPrompt: false,
      repliesAfterRetry: ["whole answer"],
      unchangedReadsAfterRetry: 0,
    });
    const startedAt = Date.now();

    const chatReply = await retryFailedReply(page, 5_000);

    expect(chatReply.reply).toBe("whole answer");
    expect(Date.now() - startedAt).toBeLessThan(2_000);
  });

  test("never clicks Retry when the command stops while the page is read", async () => {
    const pause = new AbortController();
    const readFunctionNames: string[] = [];
    const page = createIdleTab({
      url() {
        return conversationUrl;
      },
      async evaluate(browserFunction) {
        readFunctionNames.push(browserFunction.name);
        pause.abort();

        return ["first answer"] as never;
      },
    });

    await expect(
      retryFailedReply(page, 5_000, undefined, pause.signal),
    ).rejects.toThrow(
      "The command stopped before the retry. Nothing was retried.",
    );
    expect(readFunctionNames.length).toBeGreaterThan(0);
    expect(readFunctionNames).not.toContain("clickRetryOnFailedReply");
  });

  test("refuses at once when the retry fails again before the words change", async () => {
    let isRetried = false;
    const page = createIdleTab({
      url() {
        return conversationUrl;
      },
      async evaluate(browserFunction) {
        switch (browserFunction.name) {
          case "clickRetryOnFailedReply":
            isRetried = true;
            return "clicked" as never;
          case "hasRetriedAlert":
            return false as never;
          case "getFailedReplyBanner":
            return {
              message: "Connection interrupted.",
              prompt: "second prompt",
              hasAnswerAfterPrompt: true,
            } as never;
          default:
            return ["first answer", "cut of"] as never;
        }
      },
    });
    const startedAt = Date.now();

    await expect(retryFailedReply(page, 5_000)).rejects.toThrow(
      "ChatGPT failed to reply: Connection interrupted.",
    );
    expect(isRetried).toBe(true);
    expect(Date.now() - startedAt).toBeLessThan(2_000);
  });
});
