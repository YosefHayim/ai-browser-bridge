import { describe, expect, test } from "vitest";
import {
  parseConversationIdFromUrl,
  type RememberedConversation,
  rememberConversation,
} from "./remembered-conversation.ts";

describe("rememberConversation", () => {
  test("reads the Conversation id from its URL", () => {
    const active: RememberedConversation = {};

    rememberConversation(active, "https://chatgpt.com/c/kept?model=gpt");

    expect(active.conversationId).toBe("kept");
  });

  test("leaves the remembered Conversation when the page is still home", () => {
    const active: RememberedConversation = { conversationId: "kept" };

    rememberConversation(active, "https://chatgpt.com/");

    expect(active.conversationId).toBe("kept");
  });
});

describe("parseConversationIdFromUrl", () => {
  test("decodes the id in a conversation address", () => {
    expect(
      parseConversationIdFromUrl("https://chatgpt.com/c/local-chatgpt%3Akept"),
    ).toBe("local-chatgpt:kept");
  });

  test("finds no id in an address with a broken escape", () => {
    expect(
      parseConversationIdFromUrl("https://chatgpt.com/c/kept%E0%A4%A"),
    ).toBe(undefined);
  });
});
