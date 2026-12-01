import { describe, expect, test } from "vitest";
import { readReplyDelta } from "./growing-reply.ts";

describe("readReplyDelta", () => {
  test("returns only the new characters", () => {
    expect(readReplyDelta("Hello", "Hello there")).toBe(" there");
  });

  test("returns the full reply when the text is rewritten", () => {
    expect(readReplyDelta("Hello there", "Hi")).toBe("Hi");
  });
});
