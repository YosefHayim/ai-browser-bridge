import { describe, expect, test } from "vitest";
import type { CliOptionValues } from "../parse-args.ts";
import { pickAskConversation, refuseExtraAskFlags } from "./ask.ts";

function createAskFlags(overrides: Partial<CliOptionValues>): CliOptionValues {
  return {
    asJson: false,
    startNew: false,
    follow: false,
    ...overrides,
  };
}

describe("pickAskConversation", () => {
  test("continues an existing Conversation", () => {
    expect(
      pickAskConversation(createAskFlags({ conversation: "kept" })),
    ).toEqual({
      conversationId: "kept",
      startNew: false,
    });
  });

  test("allows only the tools that site shows", () => {
    expect(() =>
      refuseExtraAskFlags(
        createAskFlags({ provider: "claude", file: ["notes.txt"] }),
      ),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(createAskFlags({ provider: "claude", search: true })),
    ).toThrow("Claude ask does not take --search.");
    expect(() =>
      refuseExtraAskFlags(createAskFlags({ provider: "gemini", image: true })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(createAskFlags({ provider: "grok", research: true })),
    ).toThrow("Grok ask does not take --research.");
    expect(() =>
      refuseExtraAskFlags(
        createAskFlags({ provider: "deepseek", research: true }),
      ),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(
        createAskFlags({ provider: "deepseek", model: "chat" }),
      ),
    ).toThrow("Deepseek ask does not take --model.");
    expect(() =>
      refuseExtraAskFlags(
        createAskFlags({ provider: "claude", model: "Sonnet" }),
      ),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(createAskFlags({ provider: "gemini", stop: true })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(createAskFlags({ provider: "arena", stop: true })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(createAskFlags({ provider: "claude", stop: true })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(
        createAskFlags({ provider: "arena", mode: "battle" }),
      ),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(
        createAskFlags({ provider: "claude", mode: "battle" }),
      ),
    ).toThrow("Claude ask does not take --mode.");
    expect(() =>
      refuseExtraAskFlags(createAskFlags({ provider: "duck", search: true })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(createAskFlags({ provider: "duck", research: true })),
    ).toThrow("Duck ask does not take --research.");
    expect(() =>
      refuseExtraAskFlags(
        createAskFlags({ provider: "arena", file: ["notes.txt"] }),
      ),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(createAskFlags({ provider: "arena", image: true })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(createAskFlags({ provider: "arena", model: "Max" })),
    ).not.toThrow();
    expect(() =>
      refuseExtraAskFlags(
        createAskFlags({ provider: "arena", research: true }),
      ),
    ).toThrow("Arena ask does not take --research.");
    expect(() =>
      refuseExtraAskFlags(
        createAskFlags({ provider: "arena", reasoning: "High" }),
      ),
    ).toThrow("Arena ask does not take --reasoning.");
  });

  test("rejects a new Conversation and an existing one together", () => {
    expect(() =>
      pickAskConversation(
        createAskFlags({ conversation: "kept", startNew: true }),
      ),
    ).toThrow("either --new or --conversation");
  });
});
