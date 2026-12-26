import { describe, expect, test } from "vitest";
import { describeAnswer } from "./print-answer.ts";

describe("describeAnswer", () => {
  test("prints done, a list, and JSON", () => {
    expect(describeAnswer(null, false)).toBe("Done.\n");
    expect(describeAnswer([], false)).toBe("None.\n");
    expect(
      describeAnswer(
        [{ id: "chat-1", title: "Packing" }, { title: "Digest" }],
        false,
      ),
    ).toBe("chat-1\tPacking\nDigest\n");
    expect(describeAnswer({ streaming: false }, true)).toBe(
      `${JSON.stringify({ streaming: false }, null, 2)}\n`,
    );
  });
});

describe("describeAnswer with page text", () => {
  test("drops terminal escape codes from text a page sent", () => {
    expect(describeAnswer("title\u001b]0;owned\u0007", false)).toBe(
      "title]0;owned\n",
    );
    expect(
      describeAnswer([{ id: "chat-1", title: "a\u001b[2Jb" }], false),
    ).toBe("chat-1\ta[2Jb\n");
  });
});
