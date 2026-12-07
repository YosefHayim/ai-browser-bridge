import { describe, expect, test } from "vitest";
import { describeHoldAnswer } from "./print-held.ts";

describe("describeHoldAnswer", () => {
  test("prints done, a list, and JSON", () => {
    expect(describeHoldAnswer(null, false)).toBe("Done.\n");
    expect(describeHoldAnswer([], false)).toBe("None.\n");
    expect(
      describeHoldAnswer(
        [{ id: "chat-1", title: "Packing" }, { title: "Digest" }],
        false,
      ),
    ).toBe("chat-1\tPacking\nDigest\n");
    expect(describeHoldAnswer({ streaming: false }, true)).toBe(
      `${JSON.stringify({ streaming: false }, null, 2)}\n`,
    );
  });
});

describe("describeHoldAnswer with page text", () => {
  test("drops terminal escape codes from text a page sent", () => {
    expect(describeHoldAnswer("title\u001b]0;owned\u0007", false)).toBe(
      "title]0;owned\n",
    );
    expect(
      describeHoldAnswer([{ id: "chat-1", title: "a\u001b[2Jb" }], false),
    ).toBe("chat-1\ta[2Jb\n");
  });
});
