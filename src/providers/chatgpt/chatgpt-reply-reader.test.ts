import { describe, expect, test } from "vitest";
import { ReplyListener } from "@/chat/reply-listener.ts";
import { createIdleTab, createPageFramesTab } from "../../browser/idle-tab.ts";
import {
  getReplies,
  getSettledReplies,
  waitForReply,
} from "./chatgpt-reply-reader.ts";

class HeardReplies extends ReplyListener {
  readonly replies: string[] = [];

  override async receive(reply: string): Promise<void> {
    this.replies.push(reply);
  }
}

describe("getReplies", () => {
  test("removes duplicate nested nodes", async () => {
    const page = createPageFramesTab([
      ["first reply", "first reply", "second reply"],
    ]);

    const replies = await getReplies(page);

    expect(replies).toEqual(["first reply", "second reply"]);
  });
});

describe("waitForReply", () => {
  test("reports the reply as it grows and returns the settled text", async () => {
    const page = createPageFramesTab([
      ["older"],
      ["older", "Hi"],
      ["older", "Hi there"],
      ["older", "Hi there"],
      ["older", "Hi there"],
    ]);
    const heard = new HeardReplies();

    const reply = await waitForReply(page, ["older"], 5_000, heard);

    expect(heard.replies).toEqual(["Hi", "Hi there"]);
    expect(reply).toBe("Hi there");
  });

  test("returns a reply added after the known turns", async () => {
    const page = createPageFramesTab([
      ["pong", "quiet harbor"],
      ["pong", "quiet harbor", "open sky"],
      ["pong", "quiet harbor", "open sky"],
    ]);

    const reply = await waitForReply(page, ["pong", "quiet harbor"], 5_000);

    expect(reply).toBe("open sky");
  });

  test("ignores replies already on the page", async () => {
    const knownReplies = ["pong", "morning light", "quiet harbor"];
    const page = createPageFramesTab([
      ["quiet harbor"],
      knownReplies,
      ["morning light", "quiet harbor"],
    ]);

    await expect(waitForReply(page, knownReplies, 600)).rejects.toThrow(
      "Timed out waiting",
    );
  });

  test("keeps waiting when the page navigates", async () => {
    const page = createPageFramesTab(
      [
        ["pong", "quiet harbor", "open sky"],
        ["pong", "quiet harbor", "open sky"],
      ],
      1,
    );

    const reply = await waitForReply(page, ["pong", "quiet harbor"], 5_000);

    expect(reply).toBe("open sky");
  });

  test("refuses a cut-off reply once the page shows the failure", async () => {
    let bannerChecks = 0;
    const page = createIdleTab({
      url() {
        return "https://chatgpt.com/c/6a1f0c3e-1b2c-4d5e-8f90-123456789abc";
      },
      async evaluate(browserFunction) {
        if (browserFunction.name == "getFailedReplyBanner") {
          bannerChecks += 1;

          const isBannerShowing = bannerChecks > 1;

          if (isBannerShowing) {
            return {
              message: "No response from ChatGPT.",
              prompt: "Hi",
              hasAnswerAfterPrompt: true,
            } as never;
          }

          return null as never;
        }

        // No saved copy can be read, so the page alone decides.
        if (browserFunction.name == "sendChatGptAttempt") {
          return { kind: "unreachable", reason: "offline" } as never;
        }

        // The cut-off reply has stopped, so the page shows no Stop button.
        if (browserFunction.name == "getLivePageSnapshot") {
          return {
            streaming: false,
            imagesInProgress: 0,
            assistantLine: "",
            noticeLines: [],
          } as never;
        }

        return ["older", "Hel"] as never;
      },
    });

    await expect(waitForReply(page, ["older"], 5_000)).rejects.toThrow(
      'ChatGPT failed to reply: No response from ChatGPT. Run "bridge retry 6a1f0c3e-1b2c-4d5e-8f90-123456789abc" to try again.',
    );
  });

  test("keeps waiting through a pause while the saved answer is still coming", async () => {
    const pageFrames = [
      ["older", "Hi"],
      ["older", "Hi"],
      ["older", "Hi there"],
      ["older", "Hi there"],
    ];
    const savedAnswerStatuses = ["in_progress", "finished_successfully"];
    const page = createSavedChatTab(
      pageFrames,
      [],
      function pickSavedChatAttempt() {
        const answerStatus = savedAnswerStatuses.shift();

        if (answerStatus == null)
          throw new Error("The saved copy was read too often.");

        return createSavedChatAttempt(answerStatus);
      },
    );

    const reply = await waitForReply(page, ["older"], 5_000);

    expect(reply).toBe("Hi there");
    expect(savedAnswerStatuses).toEqual([]);
  });

  test("returns the page reply when the saved copy cannot be read and Stop is gone", async () => {
    const pageFrames = [
      ["older", "Hi"],
      ["older", "Hi"],
    ];
    const page = createSavedChatTab(
      pageFrames,
      [],
      function pickSavedChatAttempt() {
        return { kind: "answered", http: { status: 500, bodyText: "" } };
      },
    );

    const reply = await waitForReply(page, ["older"], 1_000);

    expect(reply).toBe("Hi");
  });

  test("keeps waiting past the opening line while the saved copy is rate-limited and Stop shows", async () => {
    // A search answer first shows a short opening line, then pauses while
    // ChatGPT searches. Meanwhile the saved copy answers "Too many requests".
    const pageFrames = [
      ["older", "Let me search the web."],
      ["older", "Let me search the web."],
      ["older", "Let me search the web.", "Grass is green."],
      ["older", "Let me search the web.", "Grass is green."],
    ];
    const stopButtonChecks = [true, false];
    const page = createSavedChatTab(
      pageFrames,
      stopButtonChecks,
      function pickSavedChatAttempt() {
        return {
          kind: "answered",
          http: { status: 429, bodyText: '{"detail":"Too many requests"}' },
        };
      },
    );

    const reply = await waitForReply(page, ["older"], 10_000);

    expect(reply).toBe("Grass is green.");
    expect(stopButtonChecks).toEqual([]);
  }, 15_000);

  test("fails when no new reply arrives", async () => {
    const page = createPageFramesTab([[]]);

    await expect(waitForReply(page, [], 400)).rejects.toThrow(
      "Timed out waiting",
    );
  });
});

describe("getSettledReplies", () => {
  test("waits until the same turns appear twice", async () => {
    const page = createPageFramesTab([
      ["pong"],
      ["pong", "quiet harbor"],
      ["pong", "quiet harbor"],
    ]);

    const replies = await getSettledReplies(page);

    expect(replies).toEqual(["pong", "quiet harbor"]);
  });
});

// A tab on a saved chat. The page shows the frames in order and keeps the
// last one; each read of the saved copy asks pickSavedChatAttempt. Each look
// for the Stop button takes the next answer from stopButtonChecks; once they
// run out, the Stop button is gone.
function createSavedChatTab(
  pageFrames: readonly string[][],
  stopButtonChecks: boolean[],
  pickSavedChatAttempt: () => unknown,
) {
  let frameIndex = 0;

  return createIdleTab({
    url() {
      return "https://chatgpt.com/c/6a1f0c3e-1b2c-4d5e-8f90-123456789abc";
    },
    async evaluate(browserFunction) {
      switch (browserFunction.name) {
        case "getFailedReplyBanner":
        case "markShownAlerts":
          return null as never;
        case "installAnswerWordsReader":
          return undefined as never;
        case "sendChatGptAttempt":
          return pickSavedChatAttempt() as never;
        case "getLivePageSnapshot": {
          const isStopShown = stopButtonChecks.shift() == true;

          return {
            streaming: isStopShown,
            imagesInProgress: 0,
            assistantLine: "",
            noticeLines: [],
          } as never;
        }
        case "getAssistantReplies": {
          const lastFrameIndex = pageFrames.length - 1;
          const pageFrame = pageFrames[Math.min(frameIndex, lastFrameIndex)];

          frameIndex += 1;

          return pageFrame as never;
        }
      }

      // A renamed page read would otherwise fall through and skip its check.
      throw new Error(`The test tab does not answer ${browserFunction.name}.`);
    },
  });
}

// The saved copy of a chat with one prompt and one answer in the given status.
function createSavedChatAttempt(answerStatus: string): unknown {
  const savedChat = {
    current_node: "answer",
    mapping: {
      root: { parent: null, message: null },
      prompt: {
        parent: "root",
        message: {
          id: "prompt",
          author: { role: "user" },
          content: { content_type: "text", parts: ["Hi"] },
          status: "finished_successfully",
          recipient: "all",
          metadata: {},
        },
      },
      answer: {
        parent: "prompt",
        message: {
          id: "answer",
          author: { role: "assistant" },
          content: { content_type: "text", parts: ["Hi there"] },
          status: answerStatus,
          recipient: "all",
          metadata: {},
        },
      },
    },
  };

  return {
    kind: "answered",
    http: { status: 200, bodyText: JSON.stringify(savedChat) },
  };
}
