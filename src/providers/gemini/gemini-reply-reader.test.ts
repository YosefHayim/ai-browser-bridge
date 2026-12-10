import { afterEach, describe, expect, test, vi } from "vitest";
import { createIdleTab, createPageFramesTab } from "@/browser/idle-tab.ts";
import { gemini } from "./gemini.ts";

interface ShownResponse {
  words: string;
  hasActionRow: boolean;
}

// Stands in for the page's Gemini answers, so the real page function runs here.
function showGeminiResponses(shownResponses: readonly ShownResponse[]): void {
  const responseNodes = shownResponses.map(
    function createResponseNode(shownResponse) {
      const responseNode = {
        words: shownResponse.words,
        parentElement: null,
        closest(selector: string) {
          if (selector == "model-response") return responseNode;

          return null;
        },
        querySelector(selector: string) {
          const isActionRow = selector == "message-actions";

          if (isActionRow && shownResponse.hasActionRow) return {};

          return null;
        },
      };

      return responseNode;
    },
  );

  vi.stubGlobal("document", {
    querySelectorAll() {
      return responseNodes;
    },
  });
  vi.stubGlobal("window", {
    bridgeReadAnswerWords(responseNode: { words: string }) {
      return responseNode.words;
    },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getGeminiReplies", () => {
  test("skips an answer whose action row has not arrived yet", async () => {
    showGeminiResponses([
      { words: "A finished answer.", hasActionRow: true },
      { words: "An answer still bei", hasActionRow: false },
    ]);

    const page = createIdleTab({
      async evaluate(browserFunction) {
        const isReaderInstall =
          browserFunction.name == "installAnswerWordsReader";

        if (isReaderInstall) return undefined as never;

        return (await browserFunction(undefined as never)) as never;
      },
    });
    const replies = await gemini.getReplies(page);

    expect(replies).toEqual(["A finished answer."]);
  });
});

describe("getReplies", () => {
  test("keeps one copy of the assistant text", async () => {
    const page = createPageFramesTab([["ready", "ready"]]);
    const replies = await gemini.getReplies(page);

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
    const reply = await gemini.waitForReply(page, ["older"], 2_000);

    expect(reply).toBe("ready");
  });
});
