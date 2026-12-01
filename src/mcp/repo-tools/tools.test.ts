import { describe, expect, test } from "vitest";
import type { ToolApprovalGate } from "./approvals.ts";
import { createToolRateLimiter, createToolReply, runTool } from "./tools.ts";

const allowAll: ToolApprovalGate = {
  async authorize(): Promise<boolean> {
    return true;
  },
};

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

  test("sanitizes control sequences and inline secrets", () => {
    const reply = createToolReply(
      "\u001B[31mtoken: abc123456\u001B[0m sk-livekey123456",
    );
    const replyText = readReplyText(reply);

    expect(replyText).not.toContain("\u001B");
    expect(replyText).toContain("token: [redacted]");
    expect(replyText).not.toContain("sk-livekey123456");
  });
});

describe("createToolRateLimiter", () => {
  test("allows each Tool once per window", () => {
    const rateLimiter = createToolRateLimiter(60_000, 1);

    expect(rateLimiter.allows("read_file")).toBe(true);
    expect(rateLimiter.allows("read_file")).toBe(false);
    expect(rateLimiter.allows("git_diff")).toBe(true);
  });

  test("runTool returns an error after the Tool window is exhausted", async () => {
    const rateLimiter = createToolRateLimiter(60_000, 1);
    const toolContext = { repoRoot: ".", approvals: allowAll, rateLimiter };

    await runTool("unknown_tool", {}, toolContext);
    const limitedReply = await runTool("unknown_tool", {}, toolContext);

    expect(limitedReply.isError).toBe(true);
    expect(readReplyText(limitedReply)).toContain("rate limited");
  });
});

function readReplyText(reply: { content: Array<{ text: string }> }): string {
  const [content] = reply.content;
  if (content == null) throw new Error("Tool reply has no content");

  return content.text;
}
