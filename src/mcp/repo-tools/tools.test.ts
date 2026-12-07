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

    expect(pickToolReply(reply)).toBe("file is unchanged");
  });

  test("trims oversized Tool output", () => {
    const outputLimit = 20_000;
    const longMessage = `${"a".repeat(outputLimit)}trailing text`;
    const reply = createToolReply(longMessage);
    const printedReply = pickToolReply(reply);

    expect(printedReply.startsWith("a".repeat(outputLimit))).toBe(true);
    expect(printedReply).toContain("[trimmed: output exceeded 20000 chars]");
  });

  test("sanitizes control sequences and inline secrets", () => {
    const reply = createToolReply(
      "\u001B[31mtoken: abc123456\u001B[0m sk-livekey123456",
    );
    const printedReply = pickToolReply(reply);

    expect(printedReply).not.toContain("\u001B");
    expect(printedReply).toContain("token: [redacted]");
    expect(printedReply).not.toContain("sk-livekey123456");
  });
});

describe("createToolRateLimiter", () => {
  test("allows each Tool once per window", () => {
    const rateLimiter = createToolRateLimiter(60_000, 1);

    expect(rateLimiter.canAcceptToolCall("read_file")).toBe(true);
    expect(rateLimiter.canAcceptToolCall("read_file")).toBe(false);
    expect(rateLimiter.canAcceptToolCall("git_diff")).toBe(true);
  });

  test("runTool returns an error after the Tool window is exhausted", async () => {
    const rateLimiter = createToolRateLimiter(60_000, 1);
    const toolSetup = { repoRoot: ".", approvals: allowAll, rateLimiter };

    await runTool("unknown_tool", {}, toolSetup);
    const limitedReply = await runTool("unknown_tool", {}, toolSetup);

    expect(limitedReply.isError).toBe(true);
    expect(pickToolReply(limitedReply)).toContain("rate limited");
  });
});

function pickToolReply(reply: { content: Array<{ text: string }> }): string {
  const [firstBlock] = reply.content;
  if (firstBlock == null) throw new Error("Tool reply has no content");

  return firstBlock.text;
}
