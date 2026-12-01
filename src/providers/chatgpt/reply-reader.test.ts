import { describe, expect, test } from "vitest";
import { ReplyListener } from "@/chat/reply-listener.ts";
import { readReplies, waitForReply } from "./reply-reader.ts";
import { ScriptedPage } from "./scripted-page.ts";

class HeardReplies extends ReplyListener {
  readonly replies: string[] = [];

  override async receive(replyText: string): Promise<void> {
    this.replies.push(replyText);
  }
}

describe("readReplies", () => {
  test("removes duplicate nested nodes", async () => {
    const page = new ScriptedPage([
      ["first reply", "first reply", "second reply"],
    ]);

    const replies = await readReplies(page);

    expect(replies).toEqual(["first reply", "second reply"]);
  });
});

describe("waitForReply", () => {
  test("reports the reply as it grows and returns the settled text", async () => {
    const page = new ScriptedPage([
      ["older"],
      ["older", "Hi"],
      ["older", "Hi there"],
      ["older", "Hi there"],
      ["older", "Hi there"],
    ]);
    const heard = new HeardReplies();

    const reply = await waitForReply(page, 1, 5_000, heard);

    expect(heard.replies).toEqual(["Hi", "Hi there"]);
    expect(reply).toBe("Hi there");
  });

  test("fails when no new reply arrives", async () => {
    const page = new ScriptedPage([[]]);

    await expect(waitForReply(page, 0, 400)).rejects.toThrow(
      "Timed out waiting",
    );
  });
});
