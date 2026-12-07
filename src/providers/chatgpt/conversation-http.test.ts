import { describe, expect, test } from "vitest";
import {
  getConversationApiPath,
  requireConversationHttp,
} from "./conversation-http.ts";

describe("getConversationApiPath", () => {
  test("escapes the id inside the path", () => {
    expect(getConversationApiPath("a/b?c")).toBe(
      "/backend-api/conversation/a%2Fb%3Fc",
    );
  });

  test("refuses ids that would walk up the path", () => {
    expect(() => getConversationApiPath("..")).toThrow(
      '".." is not a conversation id.',
    );
    expect(() => getConversationApiPath(".")).toThrow(
      '"." is not a conversation id.',
    );
  });
});

describe("requireConversationHttp", () => {
  test("names a missing conversation", () => {
    expect(() =>
      requireConversationHttp({ status: 404 }, "thread", "c1"),
    ).toThrow("No conversation c1.");
  });

  test("names a rate limit", () => {
    expect(() =>
      requireConversationHttp({ status: 429 }, "thread", "c1"),
    ).toThrow("ChatGPT rate-limited the chat thread (HTTP 429).");
  });

  test("names any other failure", () => {
    expect(() =>
      requireConversationHttp({ status: 500 }, "thread", "c1"),
    ).toThrow("ChatGPT chat thread failed with HTTP 500.");
  });

  test("passes a good reply", () => {
    expect(() =>
      requireConversationHttp({ status: 200 }, "thread", "c1"),
    ).not.toThrow();
  });
});
