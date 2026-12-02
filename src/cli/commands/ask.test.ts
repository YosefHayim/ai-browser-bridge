import { describe, expect, test } from "vitest";
import type { CliOptionValues } from "../parse-args.ts";
import { readAskConversation, refuseExtraAskFlags } from "./ask.ts";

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

  test("rejects ChatGPT-only flags on Claude", () => {
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "claude" })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "claude", search: true })),
    ).toThrow("Claude ask does not take --search.");
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "gemini", file: "notes.txt" })),
    ).toThrow("Gemini ask does not take --file.");
  });

  test("rejects a new Conversation and an existing one together", () => {
    expect(() =>
      readAskConversation(flags({ conversation: "kept", startNew: true })),
    ).toThrow("either --new or --conversation");
  });
});
