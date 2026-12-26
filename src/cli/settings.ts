// Resolves the target repo and the ports for this run.
// The repo is the git root of the launch directory, or that directory when it is not a git checkout.

import { execFileSync } from "node:child_process";
import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { isLoopbackCdpUrl, isPortNumber } from "@/browser/cdp-address.ts";

// The background wait gets the webhook address here, not on its command
// line, because other users of the computer can read command lines.
export const webhookUrlVariable = "BRIDGE_WEBHOOK_URL";

// git answers at once; a stuck repo hook or network folder should not hang the command.
const gitRootTimeoutMilliseconds = 5000;

export interface ResolvedSettings {
  repoPath: string;
  debugPort?: number;
  cdpUrl?: string;
}

export interface UnparsedCliSettings {
  repo?: string;
  debugPort?: string;
  cdpUrl?: string;
}

export function getWebhookUrlSetting(): string | undefined {
  const webhookUrl = process.env[webhookUrlVariable];
  const hasWebhookUrl = webhookUrl != null && webhookUrl.length > 0;

  if (hasWebhookUrl == false) {
    return undefined;
  }

  return webhookUrl;
}

export async function findRepoRoot(directory: string): Promise<string> {
  const absoluteDirectory = resolve(directory);

  try {
    const gitRoot = execFileSync(
      "git",
      ["-C", absoluteDirectory, "rev-parse", "--show-toplevel"],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: gitRootTimeoutMilliseconds,
      },
    ).trim();

    return await realpath(gitRoot);
  } catch {
    return await realpath(absoluteDirectory);
  }
}

export async function getSettings(
  flags: UnparsedCliSettings,
): Promise<ResolvedSettings> {
  const repoPath = await findRepoRoot(flags.repo ?? process.cwd());
  const settings: ResolvedSettings = { repoPath };

  if (flags.debugPort != null) {
    const debugPort = Number(flags.debugPort);
    const isDebugPortValid = isPortNumber(debugPort);

    if (isDebugPortValid == false) {
      throw new Error(`Invalid debug port: ${flags.debugPort}`);
    }

    settings.debugPort = debugPort;
  }

  if (flags.cdpUrl != null) {
    const isCdpUrlLocal = isLoopbackCdpUrl(flags.cdpUrl);

    if (isCdpUrlLocal == false) {
      throw new Error(
        `Invalid CDP URL. Use an http, https, ws, or wss address on 127.0.0.1, localhost, or [::1].`,
      );
    }

    settings.cdpUrl = flags.cdpUrl;
  }

  return settings;
}
