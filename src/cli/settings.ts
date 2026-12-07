// Resolves the target repo and the ports for this run.
// The repo is the git root of the launch directory, or that directory when it is not a git checkout.

import { execFileSync } from "node:child_process";
import { realpath } from "node:fs/promises";
import { resolve } from "node:path";

export interface ResolvedSettings {
  repoPath: string;
  mcpPort: number;
  debugPort?: number;
  cdpUrl?: string;
}

export interface UnparsedCliSettings {
  repo?: string;
  port?: string;
  debugPort?: string;
  cdpUrl?: string;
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
  const defaultMcpPort = 8_765;
  const repoPath = await findRepoRoot(flags.repo ?? process.cwd());
  const mcpPort = Number(flags.port ?? defaultMcpPort);
  const isMcpPortValid = isPortNumber(mcpPort);

  if (isMcpPortValid == false) {
    throw new Error(`Invalid MCP port: ${flags.port}`);
  }

  const settings: ResolvedSettings = { repoPath, mcpPort };

  if (flags.debugPort != null) {
    const debugPort = Number(flags.debugPort);
    const isDebugPortValid = isPortNumber(debugPort);

    if (isDebugPortValid == false) {
      throw new Error(`Invalid debug port: ${flags.debugPort}`);
    }

    settings.debugPort = debugPort;
  }

  if (flags.cdpUrl != null) settings.cdpUrl = flags.cdpUrl;

  return settings;
}

function isPortNumber(candidate: number): boolean {
  const isInteger = Number.isInteger(candidate);

  if (isInteger == false) return false;

  return candidate > 0;
}
