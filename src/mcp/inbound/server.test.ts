import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { describe, expect, test } from "vitest";
import type { ToolApprovalGate } from "./approvals.ts";
import { startInboundMcpServer } from "./server.ts";

const allowAll: ToolApprovalGate = {
  async authorize(): Promise<boolean> {
    return true;
  },
};

describe("startInboundMcpServer", () => {
  test("serves 2026-07-28 Tools over Streamable HTTP", async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), "bridge-mcp-"));
    await writeFile(join(repoRoot, "note.txt"), "hello from the sandbox", "utf8");

    // Port 0 asks the OS for a free port.
    const handle = await startInboundMcpServer({ repoRoot, approvals: allowAll }, 0);
    const client = new Client(
      { name: "bridge-2026-test", version: "0.0.0" },
      { versionNegotiation: { mode: { pin: "2026-07-28" } } },
    );

    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(handle.localUrl)));
      expect(client.getProtocolEra()).toBe("modern");

      const listedTools = await client.listTools();
      const toolNames = listedTools.tools.map(readToolName).sort();
      expect(toolNames).toEqual(["apply_patch", "git_diff", "grep_code", "install", "read_file"]);

      const readTool = findTool(listedTools.tools, "read_file");
      expect(readTool.annotations?.readOnlyHint).toBe(true);
      const installTool = findTool(listedTools.tools, "install");
      expect(installTool.annotations?.destructiveHint).toBe(true);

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

function findTool(
  tools: Array<{
    name: string;
    annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
  }>,
  toolName: string,
): { annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } } {
  const foundTool = tools.find((tool) => tool.name == toolName);
  if (foundTool == null) throw new Error(`Tool not listed: ${toolName}`);

  return foundTool;
}
