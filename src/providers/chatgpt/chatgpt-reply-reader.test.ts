import { describe, expect, test } from "vitest";
import { ReplyListener } from "@/chat/reply-listener.ts";
import { createPageFramesTab } from "../../browser/idle-tab.ts";
import {
  getReplies,
  getSettledReplies,
  waitForReply,
} from "./chatgpt-reply-reader.ts";

class HeardReplies extends ReplyListener {
  readonly replies: string[] = [];

  override async receive(reply: string): Promise<void> {
    this.replies.push(reply);
  }
}

describe("getReplies", () => {
  test("removes duplicate nested nodes", async () => {
    const page = createPageFramesTab([
      ["first reply", "first reply", "second reply"],
    ]);

    const replies = await getReplies(page);

    expect(replies).toEqual(["first reply", "second reply"]);
  });
});

describe("waitForReply", () => {
  test("reports the reply as it grows and returns the settled text", async () => {
    const page = createPageFramesTab([
      ["older"],
      ["older", "Hi"],
      ["older", "Hi there"],
      ["older", "Hi there"],
      ["older", "Hi there"],
    ]);
    const heard = new HeardReplies();

    const reply = await waitForReply(page, ["older"], 5_000, heard);

    expect(heard.replies).toEqual(["Hi", "Hi there"]);
    expect(reply).toBe("Hi there");
  });

  test("returns a reply added after the known turns", async () => {
    const page = createPageFramesTab([
      ["pong", "quiet harbor"],
      ["pong", "quiet harbor", "open sky"],
      ["pong", "quiet harbor", "open sky"],
    ]);

    const reply = await waitForReply(page, ["pong", "quiet harbor"], 5_000);

    expect(reply).toBe("open sky");
  });

  test("ignores replies already on the page", async () => {
    const knownReplies = ["pong", "morning light", "quiet harbor"];
    const page = createPageFramesTab([
      ["quiet harbor"],
      knownReplies,
      ["morning light", "quiet harbor"],
    ]);

    await expect(waitForReply(page, knownReplies, 600)).rejects.toThrow(
      "Timed out waiting",
    );
  });

  test("keeps waiting when the page navigates", async () => {
    const page = createPageFramesTab(
      [
        ["pong", "quiet harbor", "open sky"],
        ["pong", "quiet harbor", "open sky"],
      ],
      1,
    );

    const reply = await waitForReply(page, ["pong", "quiet harbor"], 5_000);

    expect(reply).toBe("open sky");
  });

  test("fails when no new reply arrives", async () => {
    const page = createPageFramesTab([[]]);

    await expect(waitForReply(page, [], 400)).rejects.toThrow(
      "Timed out waiting",
    );
  });
});

describe("getSettledReplies", () => {
  test("waits until the same turns appear twice", async () => {
    const page = createPageFramesTab([
      ["pong"],
      ["pong", "quiet harbor"],
      ["pong", "quiet harbor"],
    ]);

    const replies = await getSettledReplies(page);

    expect(replies).toEqual(["pong", "quiet harbor"]);
  });
});
