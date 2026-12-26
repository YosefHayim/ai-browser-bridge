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

  // The words below are what each site really showed for this prompt.
  const formattedPrompt = `Read this, then reply with the single word: ready

| Part | State |
|---|---|
| Names | done |

\`\`\`ts
const answer = "harbor";
\`\`\`

> A quote with a [link](https://example.com) and an emoji 🚢
> - a point inside the quote

- nested list
  - [ ] open task
  - [x] closed task

---

A \\*escaped\\* star, a ~~struck~~ word and a bare https://example.com/a_b.`;

  test.each([
    [
      "Claude",
      'Read this, then reply with the single word: ready\n\n| Part | State |\n|---|---|\n| Names | done |\n\n```\nconst answer = "harbor";\n```\n\nA quote with a link and an emoji 🚢\na point inside the quote\n\nnested list\n[ ] open task\n[x] closed task\n\n---\n\nA \\*escaped\\* star, a struck word and a bare https://example.com/a_b.',
    ],
    [
      "Grok",
      'Read this, then reply with the single word: ready\n\n| Part | State |\n|---|---|\n| Names | done |\n\n```typescript\nconst answer = "harbor";\n```\n\n> A quote with a [link](https://example.com) and an emoji 🚢\n> - a point inside the quote\n\nnested list\n  - [ ] open task\n  - [x] closed task\n\nA *escaped* star, a ~~struck~~ word and a bare https://example.com/a_b.\nShow more',
    ],
    [
      "Perplexity",
      '12:27 AM\n\nRead this, then reply with the single word: ready\n\nPart\tState\nNames\tdone\n```\nts\nconst answer = "harbor";\n```\n\nA quote with a link and an emoji 🚢\n\na point inside the quote\n\nnested list\n\nopen task\n\nclosed task\n\nA *escaped* star, a struck word and a bare https://example.com/a_b.\n\nRead more',
    ],
    [
      "Duck.ai",
      'Read this, then reply with the single word: ready\n\n| Part | State |\n|---|---|\n| Names | done |\n\n```ts\nconst answer = "harbor";\n```\n\n> A quote with a [link](example.com) and an emoji 🚢\n> - a point inside the quote\n\n- nested list\n  - [ ] open task\n  - [x] closed task\n\n---\n\nA \\*escaped\\* star, a ~~struck~~ word and a bare example.com/a_b.',
    ],
  ])(
    "finds a prompt with a table, code, a quote and a link as %s shows it",
    (_siteName, shownTurn) => {
      expect(isPromptShown(shownTurn, formattedPrompt)).toBe(true);
    },
  );

  test.each([
    ["| Names | done |", "Names\topen"],
    ["> A quote with a [link](https://example.com)", "A quote with a button"],
    ["- [x] closed task", "open task"],
    ["See [the plan](https://example.com) today", "See the plan tomorrow"],
    ["if (![1, 2].includes(day))", "if (![3, 4].includes(day))"],
  ])("refuses other words in place of %j", (sentLine, shownTurn) => {
    expect(isPromptShown(shownTurn, sentLine)).toBe(false);
  });

  test.each([
    ["> Terms\n> ---\n> Pay in 30 days", "Terms\nPay in 30 days"],
    ["> ```ts\n> const answer = 1;\n> ```", "const answer = 1;"],
    [
      "See <https://example.com/plan> today",
      "See https://example.com/plan today",
    ],
    [
      "Explain ![the diagram](https://example.com/a.png)",
      "Explain\nthe diagram",
    ],
    ["Look at ![the map](https://example.com/a.png) now", "Look at\nnow"],
    ["See <https://example.com/plan> today", "See <example.com/plan> today"],
    ["Read [Foo](https://example.com/Foo_(bar)) today", "Read Foo today"],
  ])("finds %j on a page that shows it formatted", (sentPrompt, shownTurn) => {
    expect(isPromptShown(shownTurn, sentPrompt)).toBe(true);
  });

  test.each(["---", "[]", "https://"])(
    "finds the prompt %s, which has only marks",
    (sentPrompt) => {
      expect(isPromptShown(`You said ${sentPrompt}`, sentPrompt)).toBe(true);
      expect(isPromptShown("You said hello", sentPrompt)).toBe(false);
    },
  );

  test("refuses an empty prompt", () => {
    expect(isPromptShown("You said hello", " \n ")).toBe(false);
  });

  test("refuses a prompt that is only lines and table borders", () => {
    expect(isPromptShown("Any earlier --- prompt.", "---\n|---|---|")).toBe(
      false,
    );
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
