// Starts the bridge Chrome on its own profile and debugging port.
// That port accepts later connections without Chrome's Allow dialog.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { listChromeExecutablePaths } from "./chrome-doctor.ts";

// The everyday Chrome already listens on 9222 in inspect mode, and that mode
// asks for Allow on every connection. The bridge profile uses its own port.
export const bridgeDebugPort = 9333;

const bridgeStartWaitMilliseconds = 30_000;
const bridgeStartPollMilliseconds = 200;

export interface BridgeChromeCommand {
  command: string;
  args: string[];
}

export interface BridgeChromeLaunch {
  port: number;
  profileRoot: string;
  readVersion: (endpoint: string) => Promise<boolean>;
  launch: (chromeArguments: string[]) => void;
  waitMilliseconds?: number;
}

export function bridgeChromeProfileRoot(home: string = homedir()): string {
  return join(home, ".ai-browser-bridge", "chrome-profile");
}

export function listBridgeChromeArguments(
  profileRoot: string,
  port: number,
): string[] {
  return [
    `--remote-debugging-port=${port}`,
    "--remote-allow-origins=*",
    `--user-data-dir=${profileRoot}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-component-extensions-with-background-pages",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "https://chatgpt.com/",
  ];
}

export function commandForBridgeChrome(
  platform: NodeJS.Platform,
  chromeArguments: string[],
): BridgeChromeCommand {
  if (platform == "darwin") {
    return {
      command: "open",
      args: ["-na", "Google Chrome", "--args", ...chromeArguments],
    };
  }

  return {
    command: findChromeExecutable(),
    args: chromeArguments,
  };
}

export async function readBridgePortStatus(
  launch: Pick<BridgeChromeLaunch, "port" | "readVersion"> = {
    port: bridgeDebugPort,
    readVersion: readVersionReady,
  },
): Promise<"ready" | "closed"> {
  const endpoint = `http://127.0.0.1:${launch.port}`;
  const ready = await launch.readVersion(endpoint);

  if (ready) return "ready";

  return "closed";
}

export async function ensureBridgeChrome(
  launch: BridgeChromeLaunch = defaultBridgeChromeLaunch(),
): Promise<string> {
  const endpoint = `http://127.0.0.1:${launch.port}`;
  const alreadyOpen = await launch.readVersion(endpoint);

  if (alreadyOpen) return endpoint;

  await mkdir(launch.profileRoot, { recursive: true });

  const chromeArguments = listBridgeChromeArguments(
    launch.profileRoot,
    launch.port,
  );

  launch.launch(chromeArguments);

  const waitMilliseconds =
    launch.waitMilliseconds ?? bridgeStartWaitMilliseconds;
  const deadline = Date.now() + waitMilliseconds;

  while (Date.now() < deadline) {
    await delay(bridgeStartPollMilliseconds);

    const opened = await launch.readVersion(endpoint);

    if (opened) return endpoint;
  }

  throw new Error("The bridge Chrome did not open its debugging port.");
}

function defaultBridgeChromeLaunch(): BridgeChromeLaunch {
  return {
    port: bridgeDebugPort,
    profileRoot: bridgeChromeProfileRoot(),
    readVersion: readVersionReady,
    launch: startBridgeChromeProcess,
  };
}

function startBridgeChromeProcess(chromeArguments: string[]): void {
  const command = commandForBridgeChrome(process.platform, chromeArguments);
  const child = spawn(command.command, command.args, {
    detached: true,
    stdio: "ignore",
  });

  child.unref();
}

async function readVersionReady(endpoint: string): Promise<boolean> {
  try {
    const reply = await fetch(`${endpoint}/json/version`, {
      signal: AbortSignal.timeout(1_500),
    });

    await reply.arrayBuffer();

    return reply.ok;
  } catch {
    return false;
  }
}

function findChromeExecutable(): string {
  const candidates = listChromeExecutablePaths(process.platform, process.env);

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }

  throw new Error("Google Chrome was not found.");
}
