import { describe, expect, test } from "vitest";
import {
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
