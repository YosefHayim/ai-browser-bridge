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
