import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/browser-controller.ts";
import { readReplies } from "./reply-reader.ts";

class FakePage implements ChromeTab {
  private readonly replies: string[];

  constructor(replies: string[]) {
    this.replies = replies;
  }

  url(): string {
    return "https://chatgpt.com/";
  }

  async goto(): Promise<void> {}

  async count(): Promise<number> {
    return this.replies.length;
  }

  async fill(): Promise<boolean> {
    return true;
  }

  async clickFirst(): Promise<boolean> {
    return true;
  }

  async pressEnter(): Promise<void> {}

  async evaluate<Expected>(): Promise<Expected> {
    return this.replies as Expected;
  }

  async close(): Promise<void> {}
}

describe("readReplies", () => {
  test("removes duplicate nested nodes", async () => {
    const page = new FakePage(["first reply", "first reply", "second reply"]);

    const replies = await readReplies(page);

    expect(replies).toEqual(["first reply", "second reply"]);
  });
});
