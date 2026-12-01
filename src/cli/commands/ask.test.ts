import { describe, expect, test } from "vitest";
import type { CliOptionValues } from "../parse-args.ts";
import { readAskConversation } from "./ask.ts";

function flags(overrides: Partial<CliOptionValues>): CliOptionValues {
  return {
    asJson: false,
    startNew: false,
    follow: false,
    ...overrides,
  };
}

describe("readAskConversation", () => {
  test("continues an existing Conversation", () => {
    expect(readAskConversation(flags({ conversation: "kept" }))).toEqual({
      conversationId: "kept",
      startNew: false,
    });
  });

  test("rejects a new Conversation and an existing one together", () => {
    expect(() =>
      readAskConversation(flags({ conversation: "kept", startNew: true })),
    ).toThrow("either --new or --conversation");
  });
});
