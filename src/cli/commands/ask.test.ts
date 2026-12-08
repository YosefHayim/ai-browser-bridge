import { describe, expect, test } from "vitest";
import type { CliOptionValues } from "../parse-args.ts";
import {
  pickAskConversation,
  refuseDotFlags,
  refuseExtraAskFlags,
} from "./ask.ts";

function createAskFlags(overrides: Partial<CliOptionValues>): CliOptionValues {
  return {
    asJson: false,
    startNew: false,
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

describe("refuseDotFlags", () => {
  test("lets a plain Dot ask through", () => {
    expect(() =>
      refuseDotFlags(createAskFlags({ dot: true }), "Hello"),
    ).not.toThrow();
    expect(() =>
      refuseDotFlags(
        createAskFlags({ dot: true, provider: "chatgpt" }),
        "Hello",
      ),
    ).not.toThrow();
  });

  test("does nothing when --dot is not set", () => {
    expect(() =>
      refuseDotFlags(
        createAskFlags({ provider: "claude", startNew: true }),
        "Hi",
      ),
    ).not.toThrow();
  });

  test.each([
    [{ provider: "claude" }, "--dot stays on ChatGPT."],
    [
      { startNew: true },
      "--dot opens Dot's own page, so it does not take --new or --conversation.",
    ],
    [
      { conversation: "abc" },
      "--dot opens Dot's own page, so it does not take --new or --conversation.",
    ],
    [{ detach: true }, "--dot does not work with --detach yet."],
    [{ model: "GPT" }, "--dot does not take --model."],
    [
      { search: true, file: ["a.txt"] },
      "--dot does not take --file, --search.",
    ],
  ])("refuses --dot with %j", (extraFlags, message) => {
    expect(() =>
      refuseDotFlags(createAskFlags({ dot: true, ...extraFlags }), "Hello"),
    ).toThrow(message);
  });

  test("refuses --dot with no prompt", () => {
    expect(() =>
      refuseDotFlags(createAskFlags({ dot: true }), undefined),
    ).toThrow("ask --dot needs a prompt.");
  });
});
