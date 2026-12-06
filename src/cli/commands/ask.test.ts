import { describe, expect, test } from "vitest";
import type { CliOptionValues } from "../parse-args.ts";
import { pickAskConversation, refuseExtraAskFlags } from "./ask.ts";

function flags(overrides: Partial<CliOptionValues>): CliOptionValues {
  return {
    asJson: false,
    startNew: false,
    follow: false,
    ...overrides,
  };
}

describe("pickAskConversation", () => {
  test("continues an existing Conversation", () => {
    expect(pickAskConversation(flags({ conversation: "kept" }))).toEqual({
      conversationId: "kept",
      startNew: false,
    });
  });

  test("allows only the tools that site shows", () => {
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "claude", file: ["notes.txt"] })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "claude", search: true })),
    ).toThrow("Claude ask does not take --search.");
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "gemini", image: true })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "grok", research: true })),
    ).toThrow("Grok ask does not take --research.");
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "deepseek", research: true })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "deepseek", model: "chat" })),
    ).toThrow("Deepseek ask does not take --model.");
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "claude", model: "Sonnet" })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "gemini", stop: true })),
    ).toThrow("Gemini ask does not take --stop.");
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "claude", stop: true })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "arena", mode: "battle" })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "claude", mode: "battle" })),
    ).toThrow("Claude ask does not take --mode.");
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "duck", search: true })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "duck", research: true })),
    ).toThrow("Duck ask does not take --research.");
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "arena", file: ["notes.txt"] })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "arena", image: true })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "arena", model: "Max" })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "arena", research: true })),
    ).toThrow("Arena ask does not take --research.");
    expect(() =>
      refuseExtraAskFlags(flags({ provider: "arena", reasoning: "High" })),
    ).toThrow("Arena ask does not take --reasoning.");
  });

  test("rejects a new Conversation and an existing one together", () => {
    expect(() =>
      pickAskConversation(flags({ conversation: "kept", startNew: true })),
    ).toThrow("either --new or --conversation");
  });
});
