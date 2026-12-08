// Checks the detached ask the Chrome hold sends back to bridge ask --detach.

import { describe, expect, test } from "vitest";
import { pickDetachedAsk } from "./detached-ask-chatgpt.ts";

const chatId = "6a1f0c3e-1b2c-4d5e-8f90-123456789abc";

describe("pickDetachedAsk", () => {
  test("reads the conversation id and its address", () => {
    const detachedAsk = {
      conversation: chatId,
      url: `https://chatgpt.com/c/${chatId}`,
    };

    expect(pickDetachedAsk(detachedAsk)).toEqual(detachedAsk);
  });

  test("refuses an answer without one whole id and one address", () => {
    const unreadableAsks = [
      null,
      "done",
      { conversation: chatId },
      { conversation: "../x", url: "https://chatgpt.com/" },
      { conversation: chatId.toUpperCase(), url: "https://chatgpt.com/" },
      { conversation: chatId, url: "not an address" },
    ];

    for (const unreadableAsk of unreadableAsks) {
      expect(() => pickDetachedAsk(unreadableAsk)).toThrow(
        "Chrome hold sent a detached ask it could not read.",
      );
    }
  });
});
