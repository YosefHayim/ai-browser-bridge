import { describe, expect, test } from "vitest";
import { requireExactConversationId } from "./retry.ts";

const savedChatId = "6a1f0c3e-1b2c-4d5e-8f90-123456789abc";

describe("requireExactConversationId", () => {
  test("takes a whole id or the id in a conversation address", () => {
    expect(requireExactConversationId("retry", [savedChatId])).toBe(
      savedChatId,
    );
    expect(
      requireExactConversationId("retry", [` local-chatgpt:${savedChatId} `]),
    ).toBe(`local-chatgpt:${savedChatId}`);
    expect(
      requireExactConversationId("retry", [
        `https://chatgpt.com/c/local-chatgpt%3A${savedChatId}`,
      ]),
    ).toBe(`local-chatgpt:${savedChatId}`);
    expect(
      requireExactConversationId("retry", [
        `https://chatgpt.com/c/${savedChatId}?model=auto`,
      ]),
    ).toBe(savedChatId);
  });

  test("refuses a title, part of an id, or an id in capitals", () => {
    const refusedConversations = [
      "Trip plan",
      savedChatId.slice(0, 20),
      savedChatId.toUpperCase(),
      "local-chatgpt",
      "../x",
    ];

    for (const refusedConversation of refusedConversations) {
      expect(() =>
        requireExactConversationId("retry", [refusedConversation]),
      ).toThrow(
        "Pass the whole ChatGPT conversation id or its address, not a title.",
      );
    }
  });

  test("needs exactly one conversation", () => {
    const missingOrExtraConversations = [
      [],
      ["  "],
      [savedChatId, savedChatId],
    ];

    for (const positionals of missingOrExtraConversations) {
      expect(() => requireExactConversationId("retry", positionals)).toThrow(
        "Pass one conversation id or address: bridge retry <id>.",
      );
    }
  });

  test("names the command that needs the conversation", () => {
    expect(() => requireExactConversationId("wait", [])).toThrow(
      "Pass one conversation id or address: bridge wait <id>.",
    );
  });
});
