// Checks the detached ask the background Chrome process sends back to bridge
// ask --detach, and how often the send checks ChatGPT's saved copy.

import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  chooseSavedCheckPause,
  parseDetachedAsk,
  waitForSavedPrompt,
} from "./detached-ask-chatgpt.ts";

const chatId = "6a1f0c3e-1b2c-4d5e-8f90-123456789abc";
const chatUrl = `https://chatgpt.com/c/${chatId}`;

// A chat tab whose every read of the saved copy gets the scripted attempt.
function createSavedCopyTab(savedCopyAttempt: unknown): ChromeTab {
  return createIdleTab({
    url() {
      return chatUrl;
    },
    async evaluate() {
      return savedCopyAttempt as never;
    },
  });
}

// The saved copy of a chat whose only prompt has the given id.
function createSavedPromptAttempt(promptId: string): unknown {
  const savedChat = {
    current_node: promptId,
    mapping: {
      root: { parent: null, message: null },
      [promptId]: {
        parent: "root",
        message: {
          id: promptId,
          author: { role: "user" },
          content: { content_type: "text", parts: ["Hi"] },
          status: "finished_successfully",
          recipient: "all",
          metadata: {},
        },
      },
    },
  };

  return {
    kind: "answered",
    http: { status: 200, bodyText: JSON.stringify(savedChat) },
  };
}

describe("waitForSavedPrompt", () => {
  test("returns once the saved copy holds a prompt that was not there before", async () => {
    const page = createSavedCopyTab(createSavedPromptAttempt("new-prompt"));

    await expect(
      waitForSavedPrompt(page, chatId, ["old-prompt"]),
    ).resolves.toBeUndefined();
  });

  test("stops at once when ChatGPT is signed out or refuses the chat", async () => {
    const signedOutTab = createSavedCopyTab({ kind: "signed-out" });
    const refusedTab = createSavedCopyTab({
      kind: "answered",
      http: { status: 403, bodyText: "" },
    });

    await expect(waitForSavedPrompt(signedOutTab, chatId, [])).rejects.toThrow(
      `Sent the prompt to ${chatUrl}, but could not check that ChatGPT saved it: ChatGPT is signed out in Chrome.\nRun "bridge wait ${chatId}" to check.`,
    );
    await expect(waitForSavedPrompt(refusedTab, chatId, [])).rejects.toThrow(
      "ChatGPT's copy of the chat answered HTTP 403.",
    );
  });

  test("says the prompt was sent when the saved copy cannot be read", async () => {
    const page = createSavedCopyTab({
      kind: "answered",
      http: { status: 200, bodyText: "not a chat" },
    });

    await expect(waitForSavedPrompt(page, chatId, [])).rejects.toThrow(
      `Sent the prompt to ${chatUrl}, but could not check that ChatGPT saved it`,
    );
  });
});

describe("parseDetachedAsk", () => {
  test("reads the conversation id and its address", () => {
    const detachedAsk = {
      conversation: chatId,
      url: `https://chatgpt.com/c/${chatId}`,
    };

    expect(parseDetachedAsk(detachedAsk)).toEqual(detachedAsk);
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
      expect(() => parseDetachedAsk(unreadableAsk)).toThrow(
        "Background Chrome process sent a detached ask it could not read.",
      );
    }
  });
});

describe("chooseSavedCheckPause", () => {
  test("waits longer each time ChatGPT rate-limits the check, up to 8 seconds", () => {
    const pauses: number[] = [];
    let pauseMilliseconds = 1_000;

    for (let check = 0; check < 5; check += 1) {
      pauseMilliseconds = chooseSavedCheckPause(
        "rate-limited",
        pauseMilliseconds,
      );
      pauses.push(pauseMilliseconds);
    }

    expect(pauses).toEqual([2_000, 4_000, 8_000, 8_000, 8_000]);
  });

  test("goes back to one second once ChatGPT answers again", () => {
    expect(chooseSavedCheckPause("not-saved", 8_000)).toBe(1_000);
  });
});
