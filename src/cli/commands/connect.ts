// Publishes the local repo tools so ChatGPT can call them.
// It starts the MCP server, opens an ngrok HTTPS address, and shows that address on the plugins page.

import type { Interface } from "node:readline/promises";
import { callThroughChromeHold } from "@/browser/chrome-hold.ts";
import { SessionApprovals } from "@/mcp/repo-tools/approvals.ts";
import { startInboundMcpServer } from "@/mcp/repo-tools/server.ts";
import { startNgrokTunnel } from "@/ngrok-tunnel.ts";
import { type ResolvedSettings, readSettings } from "@/settings.ts";
import { ReadlineApprovalPrompt } from "../approval-prompt.ts";
import { readHoldAddress } from "../fresh-hold.ts";
import type { CliOptionValues } from "../parse-args.ts";

export async function runConnect(
  flags: CliOptionValues,
  readline: Interface,
): Promise<void> {
  const isUnsupportedProvider = isUnsupportedProviderName(flags.provider);

  if (isUnsupportedProvider) {
    throw new Error(
      `This slice supports only the chatgpt Provider, received ${flags.provider}`,
    );
  }

  const settings = await readSettings(flags);
  const approvals = new SessionApprovals(new ReadlineApprovalPrompt(readline));

  const mcp = await startInboundMcpServer(
    { repoRoot: settings.repoPath, approvals },
    settings.mcpPort,
  );

  try {
    const tunnel = await startNgrokTunnel(mcp.localUrl);
    try {
      await publishConnectorAddress(tunnel.url, settings);
    } finally {
      await tunnel.close();
    }
  } finally {
    await mcp.close();
  }
}

async function publishConnectorAddress(
  publicAddress: string,
  settings: ResolvedSettings,
): Promise<void> {
  await callThroughChromeHold({
    kind: "plugins",
    address: readHoldAddress(settings),
  });

  console.log("ChatGPT plugin setup:");
  console.log(
    "Open https://chatgpt.com/plugins, select +, then Add custom MCP server.",
  );
  console.log("Use this public endpoint URL, including /mcp:");
  console.log(publicAddress);
  console.log(
    "Review the tool list, then select Create as a plugin. Press Ctrl+C to stop.",
  );

  await waitForStop();
}

function isUnsupportedProviderName(candidate: string | undefined): boolean {
  if (candidate == null) return false;

  return candidate != "chatgpt";
}

function waitForStop(): Promise<void> {
  return new Promise<void>(listenForStop);

  function listenForStop(finish: () => void): void {
    process.once("SIGINT", reportStop);
    process.once("SIGTERM", reportStop);

    function reportStop(): void {
      finish();
    }
  }
}
