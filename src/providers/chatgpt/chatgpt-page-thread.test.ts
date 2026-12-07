import { describe, expect, test } from "vitest";
import { createIdleTab } from "../../browser/idle-tab.ts";
import {
  addFailedReply,
  describePageThread,
  getPageThread,
  type PageTurn,
} from "./chatgpt-page-thread.ts";

describe("getPageThread", () => {
  test("prints the turns the page returned", async () => {
    const page = createIdleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "getFailedReplyBanner") {
          return null as never;
        }

        const turns = [
          { speaker: "You", text: "paper" },
          { speaker: "ChatGPT", text: "paper" },
        ];

        return turns as never;
      },
    });
    const turns = await getPageThread(page);

    expect(describePageThread(turns)).toBe(
      "\nYou:\n\npaper\n\nChatGPT:\n\npaper\n",
    );
    expect(describePageThread([])).toBe("No thread on this page.\n");
  });

  test("marks the cut-off answer as failed with the page message", async () => {
    const page = createIdleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "getFailedReplyBanner") {
          return {
            message: "No response from ChatGPT.",
            prompt: "Hi",
            hasAnswerAfterPrompt: true,
          } as never;
        }

        const turns = [
          { speaker: "You", text: "Hi" },
          { speaker: "ChatGPT", text: "Hel" },
        ];

        return turns as never;
      },
    });

    const turns = await getPageThread(page);

    expect(turns).toEqual([
      { speaker: "You", text: "Hi" },
      {
        speaker: "ChatGPT",
        text: "Hel",
        status: "failed",
        error: "No response from ChatGPT.",
      },
    ]);
    expect(describePageThread(turns)).toBe(
      "\nYou:\n\nHi\n\nChatGPT:\n\nHel\n\n(ChatGPT failed to reply: No response from ChatGPT.)\n",
    );
  });
});

describe("addFailedReply", () => {
  test("adds an empty failed answer when ChatGPT wrote nothing", () => {
    const turns: PageTurn[] = [{ speaker: "You", text: "Hi" }];

    addFailedReply(turns, {
      message: "No response from ChatGPT.",
      prompt: "Hi",
      hasAnswerAfterPrompt: false,
    });

    expect(turns).toEqual([
      { speaker: "You", text: "Hi" },
      {
        speaker: "ChatGPT",
        text: "",
        status: "failed",
        error: "No response from ChatGPT.",
      },
    ]);
    expect(describePageThread(turns)).toBe(
      "\nYou:\n\nHi\n\nChatGPT:\n\n(ChatGPT failed to reply: No response from ChatGPT.)\n",
    );
  });

  test("keeps the answer of an older prompt and adds an empty failed answer", () => {
    const turns: PageTurn[] = [
      { speaker: "You", text: "Hi" },
      { speaker: "ChatGPT", text: "A1", status: "done" },
    ];

    addFailedReply(turns, {
      message: "No response.",
      prompt: "Second ask",
      hasAnswerAfterPrompt: false,
    });

    expect(turns).toEqual([
      { speaker: "You", text: "Hi" },
      { speaker: "ChatGPT", text: "A1", status: "done" },
      { speaker: "ChatGPT", text: "", status: "failed", error: "No response." },
    ]);
  });

  test("matches the prompt with its spaces collapsed", () => {
    const turns: PageTurn[] = [
      { speaker: "You", text: "Hi\n\n  there" },
      { speaker: "ChatGPT", text: "Hel" },
    ];

    addFailedReply(turns, {
      message: "No response.",
      prompt: "Hi there",
      hasAnswerAfterPrompt: true,
    });

    expect(turns[1]).toEqual({
      speaker: "ChatGPT",
      text: "Hel",
      status: "failed",
      error: "No response.",
    });
  });

  test("matches a prompt with a space the page keeps, such as an ideographic space", () => {
    const turns: PageTurn[] = [
      { speaker: "You", text: "Hi\u3000there" },
      { speaker: "ChatGPT", text: "Hel" },
    ];

    addFailedReply(turns, {
      message: "No response.",
      prompt: "Hi\u3000there",
      hasAnswerAfterPrompt: true,
    });

    expect(turns).toHaveLength(2);
    expect(turns[1]).toEqual({
      speaker: "ChatGPT",
      text: "Hel",
      status: "failed",
      error: "No response.",
    });
  });

  test("adds an empty failed answer after a prompt with no words, such as an image", () => {
    const turns: PageTurn[] = [
      { speaker: "You", text: "Hi" },
      { speaker: "ChatGPT", text: "A1", status: "done" },
    ];

    addFailedReply(turns, {
      message: "No response.",
      prompt: "",
      hasAnswerAfterPrompt: false,
    });

    expect(turns.at(1)?.status).toBe("done");
    expect(turns.at(-1)).toEqual({
      speaker: "ChatGPT",
      text: "",
      status: "failed",
      error: "No response.",
    });
  });
});
