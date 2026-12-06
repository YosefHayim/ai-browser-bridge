import { describe, expect, test } from "vitest";
import { pickPathSegment } from "./conversation-url.ts";

describe("pickPathSegment", () => {
  test("reads the id after the marker and ignores a bare home path", () => {
    expect(pickPathSegment("https://grok.com/c/kept?x=1", "/c/")).toBe("kept");
    expect(pickPathSegment("https://gemini.google.com/app", "/app/")).toBe(
      undefined,
    );
    expect(
      pickPathSegment("https://www.perplexity.ai/search/kept#top", "/search/"),
    ).toBe("kept");
  });
});
