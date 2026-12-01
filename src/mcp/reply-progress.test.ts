import { describe, expect, test } from "vitest";
import {
  McpReplyProgress,
  type ReplyProgressNotice,
} from "./reply-progress.ts";

class NoticeList {
  readonly notices: Array<{ progress: number; message: string }> = [];

  async notify(notice: ReplyProgressNotice): Promise<void> {
    this.notices.push({
      progress: notice.params.progress,
      message: notice.params.message,
    });
  }
}

describe("McpReplyProgress", () => {
  test("sends the full reply so far and increases progress", async () => {
    const notices = new NoticeList();
    const progress = new McpReplyProgress(7, notices);

    await progress.receive("Hello");
    await progress.receive("Hello there");

    expect(notices.notices).toEqual([
      { progress: 1, message: "Hello" },
      { progress: 2, message: "Hello there" },
    ]);
  });
});
