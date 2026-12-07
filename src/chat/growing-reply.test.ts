import { describe, expect, test } from "vitest";
import { getReplyDelta } from "./growing-reply.ts";

describe("getReplyDelta", () => {
  test("returns only the new characters", () => {
    expect(getReplyDelta("Hello", "Hello there")).toBe(" there");
  });

  test("returns the full reply when the text is rewritten", () => {
    expect(getReplyDelta("Hello there", "Hi")).toBe("Hi");
  });
});
