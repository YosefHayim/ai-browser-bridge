import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { describe, expect, test } from "vitest";
import type { ToolApprovalGate } from "./approvals.ts";
import { startInboundMcpServer } from "./server.ts";

const allowAll: ToolApprovalGate = {
  async authorize(): Promise<boolean> {
    return true;
  },
};

describe("startInboundMcpServer", () => {
  test("lists Tools and reads a repo file over Streamable HTTP", async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), "bridge-mcp-"));
    await writeFile(join(repoRoot, "note.txt"), "hello from the sandbox", "utf8");

    // Port 0 asks the OS for a free port.
    const handle = await startInboundMcpServer({ repoRoot, approvals: allowAll }, 0);
    const client = new Client({ name: "bridge-v1-test", version: "0.0.0" });

    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(handle.localUrl)));

      const listedTools = await client.listTools();
      const toolNames = listedTools.tools.map(readToolName).sort();
      expect(toolNames).toEqual(["apply_patch", "git_diff", "grep_code", "install", "read_file"]);

      const readReply = await client.callTool({
        name: "read_file",
        arguments: { path: "note.txt" },
      });
      expect(JSON.stringify(readReply)).toMatch(/hello from the sandbox/);

      const rejected = await fetch(handle.localUrl, {
        method: "POST",
        headers: { origin: "https://evil.example" },
        body: "{}",
      });
      expect(rejected.status).toBe(403);
      await rejected.text();
    } finally {
      await client.close();
      await handle.close();
      await rm(repoRoot, { recursive: true, force: true });
    }
  });
});

function readToolName(tool: { name: string }): string {
  return tool.name;
}
