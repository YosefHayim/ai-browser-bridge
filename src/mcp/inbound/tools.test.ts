import { describe, expect, test } from "vitest";
import { createToolReply } from "./tools.ts";

describe("createToolReply", () => {
  test("keeps short Tool output intact", () => {
    const reply = createToolReply("file is unchanged");

    expect(readReplyText(reply)).toBe("file is unchanged");
  });

  test("trims oversized Tool output", () => {
    const outputLimit = 20_000;
    const longMessage = `${"a".repeat(outputLimit)}trailing text`;
    const reply = createToolReply(longMessage);
    const replyText = readReplyText(reply);

    expect(replyText.startsWith("a".repeat(outputLimit))).toBe(true);
    expect(replyText).toContain("[trimmed: output exceeded 20000 chars]");
  });
});

function readReplyText(reply: { content: Array<{ text: string }> }): string {
  const [content] = reply.content;
  if (content == null) throw new Error("Tool reply has no content");

  return content.text;
}
