import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import type { CliOptionValues } from "../parse-args.ts";
import {
  pickAskConversation,
  refuseDotFlags,
  refuseExtraAskFlags,
  saveAskReply,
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

describe("saveAskReply", () => {
  test("saves the reply as it is and prints only where it went", async () => {
    const folder = await mkdtemp(join(tmpdir(), "ask-out-"));
    const answerPath = join(folder, "answer.md");
    const printed = vi.spyOn(console, "log").mockImplementation(() => {});
    const reply = 'First line\n\n```json\n{ "a": 1 }\n```\nLast line';

    try {
      await saveAskReply(
        {
          provider: "claude",
          reply,
          conversationUrl: "https://claude.ai/chat/kept",
        },
        answerPath,
      );

      expect(await readFile(answerPath, "utf8")).toBe(reply);
      expect((await stat(answerPath)).mode & 0o777).toBe(0o600);
      expect(printed).toHaveBeenCalledOnce();
      expect(JSON.parse(String(printed.mock.calls[0]?.[0]))).toEqual({
        provider: "claude",
        file: answerPath,
        conversationUrl: "https://claude.ai/chat/kept",
      });
    } finally {
      printed.mockRestore();
      await rm(folder, { recursive: true, force: true });
    }
  });

  test("prints the choices of a Dot reply beside the file", async () => {
    const folder = await mkdtemp(join(tmpdir(), "ask-out-"));
    const printed = vi.spyOn(console, "log").mockImplementation(() => {});

    try {
      await saveAskReply(
        {
          provider: "chatgpt",
          reply: "Dot answer",
          conversationUrl: "https://chatgpt.com/dots/abc",
          choices: ["Yes", "No"],
        },
        join(folder, "dot.md"),
      );

      expect(JSON.parse(String(printed.mock.calls[0]?.[0])).choices).toEqual([
        "Yes",
        "No",
      ]);
    } finally {
      printed.mockRestore();
      await rm(folder, { recursive: true, force: true });
    }
  });

  test("prints the reply when it cannot be saved, so it is never lost", async () => {
    const printed = vi.spyOn(console, "log").mockImplementation(() => {});

    try {
      await expect(
        saveAskReply(
          {
            provider: "claude",
            reply: "Keep me",
            conversationUrl: "https://claude.ai/chat/kept",
          },
          join(tmpdir(), "missing-ask-out-folder", "answer.md"),
        ),
      ).rejects.toThrow("could not be saved");
      expect(String(printed.mock.calls[0]?.[0])).toContain("Keep me");
    } finally {
      printed.mockRestore();
    }
  });
});
