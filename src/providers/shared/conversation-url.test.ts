import { describe, expect, test } from "vitest";
import { parsePathSegment } from "./conversation-url.ts";

describe("parsePathSegment", () => {
  test("reads the id after the marker and ignores a bare home path", () => {
    expect(parsePathSegment("https://grok.com/c/kept?x=1", "/c/")).toBe("kept");
    expect(parsePathSegment("https://gemini.google.com/app", "/app/")).toBe(
      undefined,
    );
    expect(
      parsePathSegment("https://www.perplexity.ai/search/kept#top", "/search/"),
    ).toBe("kept");
  });
});
