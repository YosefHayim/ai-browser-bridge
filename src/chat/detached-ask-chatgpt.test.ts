// Checks the detached ask the Chrome hold sends back to bridge ask --detach,
// and how often the send checks ChatGPT's saved copy.

import { describe, expect, test } from "vitest";
import {
  pickDetachedAsk,
  pickSavedCheckPause,
} from "./detached-ask-chatgpt.ts";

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

describe("pickSavedCheckPause", () => {
  test("waits longer each time ChatGPT rate-limits the check, up to 8 seconds", () => {
    const pauses: number[] = [];
    let pauseMilliseconds = 1_000;

    for (let check = 0; check < 5; check += 1) {
      pauseMilliseconds = pickSavedCheckPause(
        "rate-limited",
        pauseMilliseconds,
      );
      pauses.push(pauseMilliseconds);
    }

    expect(pauses).toEqual([2_000, 4_000, 8_000, 8_000, 8_000]);
  });

  test("goes back to one second once ChatGPT answers again", () => {
    expect(pickSavedCheckPause("not-saved", 8_000)).toBe(1_000);
  });
});
