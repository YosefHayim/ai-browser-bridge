import { describe, expect, test } from "vitest";
import { hasMoreChatPages } from "@/providers/chatgpt/projects/api.ts";

describe("hasMoreChatPages", () => {
  test("loads another screen while the page is full and scrolls remain", () => {
    expect(hasMoreChatPages(100, 1, 80)).toBe(true);
    expect(hasMoreChatPages(100, 80, 80)).toBe(false);
    expect(hasMoreChatPages(40, 1, 80)).toBe(false);
  });
});
