import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { isPromptShown, requirePromptOnPage } from "./shown-prompt.ts";

const longPrompt =
  "Answer in one word.\n\nWhat color is grass?\n- Keep it short.";

describe("isPromptShown", () => {
  test("finds a prompt whose lines the page joined with no space", () => {
    const shownTurn = "Answer in one word.What color is grass?- Keep it short.";

    expect(isPromptShown(shownTurn, longPrompt)).toBe(true);
  });

  test("finds a prompt after a label and a cut-short copy of it", () => {
    // Gemini shows "You said", then the first words, then the whole prompt.
    const shownTurn =
      "You said Answer in one word.What colo Answer in one word.What color is grass?- Keep it short.";

    expect(isPromptShown(shownTurn, longPrompt)).toBe(true);
  });

  test("finds a prompt followed by a Show more button", () => {
    const shownTurn =
      "Answer in one word. What color is grass? - Keep it short. Show more";

    expect(isPromptShown(shownTurn, longPrompt)).toBe(true);
  });

  test("finds a prompt whose list markers the page dropped", () => {
    // Perplexity shows "1. " and "- " as a formatted list, without the markers.
    const listPrompt =
      "Answer each point:\n1. What year is it?\n2) Who won?\n\nRules:\n- Be short.\n* End with DONE.";
    const shownTurn =
      "4:18 PMAnswer each point:What year is it?Who won?Rules:Be short.End with DONE.Read more";

    expect(isPromptShown(shownTurn, listPrompt)).toBe(true);
  });

  test("finds a prompt whose bold marks and heading marks the page dropped", () => {
    // Claude shows "**The customer**" as bold words and "### <niche>" as a plain line.
    const markdownPrompt =
      "Use this format:\n### <niche>\n**The customer** (English, 2 lines): who they are.\n**The ad** (Hebrew, 3–5 lines): נמאס לך?\nUse `code` and _italic_ words.";
    const shownTurn =
      "Use this format: <niche> The customer (English, 2 lines): who they are. The ad (Hebrew, 3–5 lines): נמאס לך? Use code and italic words.";

    expect(isPromptShown(shownTurn, markdownPrompt)).toBe(true);
  });

  test("refuses a page that shows other words under the same marks", () => {
    const markdownPrompt = "**The customer** (English): who they are.";
    const shownTurn = "The buyer (English): who they are.";

    expect(isPromptShown(shownTurn, markdownPrompt)).toBe(false);
  });

  test.each([
    ["2024 was a good year.", "was a good year."],
    ["-5 degrees outside.", "5 degrees outside."],
    ["1.5 times faster.", "5 times faster."],
  ])(
    "keeps %j whole, since it starts with no list marker",
    (sentLine, shownTurn) => {
      expect(isPromptShown(shownTurn, sentLine)).toBe(false);
    },
  );

  test("refuses a prompt with no words to look for", () => {
    expect(isPromptShown("Any earlier prompt.", "1. \n- ")).toBe(false);
  });

  test("refuses a page that shows the prompt lines out of order", () => {
    const shownTurn = "What color is grass?Answer in one word.- Keep it short.";

    expect(isPromptShown(shownTurn, longPrompt)).toBe(false);
  });

  test("refuses a different prompt", () => {
    const shownTurn =
      "Answer in one word.What color is the sky?- Keep it short.";

    expect(isPromptShown(shownTurn, longPrompt)).toBe(false);
  });

  test("refuses a cut-short copy alone", () => {
    const shownTurn = "You said Answer in one word.What colo";

    expect(isPromptShown(shownTurn, longPrompt)).toBe(false);
  });
});

describe("requirePromptOnPage", () => {
  test("accepts a page whose own prompt matches", async () => {
    const thread = createThreadReader([
      {
        speaker: "You",
        text: "Answer in one word.What color is grass?- Keep it short.",
      },
      { speaker: "Gemini", text: "Green." },
    ]);

    await expect(
      requirePromptOnPage(thread, createIdleTab(), longPrompt),
    ).resolves.toBeUndefined();
  });

  test("refuses a page where only the answer holds the prompt words", async () => {
    const thread = createThreadReader([
      { speaker: "You", text: "Something else entirely." },
      { speaker: "Gemini", text: longPrompt },
    ]);

    await expect(
      requirePromptOnPage(thread, createIdleTab(), longPrompt),
    ).rejects.toThrow("This reply is from another conversation.");
  });
});

// A site whose page shows the given turns.
function createThreadReader(turns: PageTurn[]) {
  return {
    async getThread() {
      return turns;
    },
  };
}
