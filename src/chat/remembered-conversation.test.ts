import { describe, expect, test } from "vitest";
import {
  pickRememberedConversation,
  type RememberedConversation,
  rememberConversation,
} from "./remembered-conversation.ts";

describe("pickRememberedConversation", () => {
  test("continues the remembered Conversation", () => {
    const active: RememberedConversation = { conversationId: "kept" };

    const conversationId = pickRememberedConversation(active, undefined, false);

    expect(conversationId).toBe("kept");
  });

  test("switches to the requested Conversation", () => {
    const active: RememberedConversation = { conversationId: "kept" };

    const conversationId = pickRememberedConversation(active, "other", false);

    expect(conversationId).toBe("other");
    expect(active.conversationId).toBe("other");
  });

  test("forgets the remembered Conversation when a new one is requested", () => {
    const active: RememberedConversation = { conversationId: "kept" };

    const conversationId = pickRememberedConversation(active, "kept", true);

    expect(conversationId).toBeUndefined();
    expect(active.conversationId).toBeUndefined();
  });
});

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
