import { describe, expect, test } from "vitest";
import { readPathSegment } from "./conversation-url.ts";

describe("readPathSegment", () => {
  test("reads the id after the marker and ignores a bare home path", () => {
    expect(readPathSegment("https://grok.com/c/kept?x=1", "/c/")).toBe("kept");
    expect(readPathSegment("https://gemini.google.com/app", "/app/")).toBe(
      undefined,
    );
    expect(
      readPathSegment("https://www.perplexity.ai/search/kept#top", "/search/"),
    ).toBe("kept");
  });
});
