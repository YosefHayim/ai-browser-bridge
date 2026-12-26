// Starts the bridge Chrome on its own profile and debugging port.
// That port accepts later connections without Chrome's Allow dialog.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { createBridgeFolder } from "@/common/private-folder.ts";
import { listChromeExecutablePaths } from "./chrome-doctor.ts";

// The everyday Chrome already listens on 9222 in inspect mode, and that mode
// asks for Allow on every connection. The bridge profile uses its own port.
export const BRIDGE_DEBUG_PORT = 9333;

// Set by --show. Without it the bridge Chrome starts hidden and never takes focus.
export const SHOW_CHROME_VARIABLE = "BRIDGE_SHOW_CHROME";

const bridgeStartWaitMilliseconds = 30_000;
const bridgeStartPollMilliseconds = 200;

export interface BridgeChromeCommand {
  command: string;
  args: string[];
}

export interface BridgeChromeLaunch {
  port: number;
  profileRoot: string;
  isVersionReady: (endpoint: string) => Promise<boolean>;
  launch: (chromeArguments: string[]) => void;
  waitMilliseconds?: number;
}

export function getBridgeChromeProfileRoot(home: string = homedir()): string {
  return join(home, ".ai-browser-bridge", "chrome-profile");
}

export function listBridgeChromeArguments(
  profileRoot: string,
  port: number,
): string[] {
  return [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileRoot}`,
    // Without it Chrome opens the profile used last, which may not be signed in.
    "--profile-directory=Default",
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

export function isBridgeChromeShown(
  environment: NodeJS.ProcessEnv = process.env,
): boolean {
  return environment[SHOW_CHROME_VARIABLE] == "1";
}

export function getBridgeChromeCommand(
  platform: NodeJS.Platform,
  chromeArguments: string[],
  isShown: boolean = isBridgeChromeShown(),
): BridgeChromeCommand {
  if (platform == "darwin") {
    // -g keeps the current app in front, -j starts Chrome hidden.
    let openFlags = "-gjna";

    if (isShown) {
      openFlags = "-na";
    }

    return {
      command: "open",
      args: [openFlags, "Google Chrome", "--args", ...chromeArguments],
    };
  }

  return {
    command: findChromeExecutable(),
    args: chromeArguments,
  };
}

export async function getBridgePortStatus(
  launch: Pick<BridgeChromeLaunch, "port" | "isVersionReady"> = {
    port: BRIDGE_DEBUG_PORT,
    isVersionReady: isVersionReady,
  },
): Promise<"ready" | "closed"> {
  const endpoint = `http://127.0.0.1:${launch.port}`;
  const ready = await launch.isVersionReady(endpoint);

  if (ready) {
    return "ready";
  }

  return "closed";
}

export async function openBridgeChrome(
  launch: BridgeChromeLaunch = getDefaultBridgeChromeLaunch(),
): Promise<string> {
  const endpoint = `http://127.0.0.1:${launch.port}`;
  // A profile from an older version may be open to other users, even while Chrome runs.
  await createBridgeFolder(launch.profileRoot);

  const alreadyOpen = await launch.isVersionReady(endpoint);

  if (alreadyOpen) {
    return endpoint;
  }

  const chromeArguments = listBridgeChromeArguments(
    launch.profileRoot,
    launch.port,
  );

  launch.launch(chromeArguments);

  const waitMilliseconds =
    launch.waitMilliseconds ?? bridgeStartWaitMilliseconds;
  const deadline = Date.now() + waitMilliseconds;

  while (Date.now() < deadline) {
    await setTimeout(bridgeStartPollMilliseconds);

    const opened = await launch.isVersionReady(endpoint);

    if (opened) {
      return endpoint;
    }
  }

  throw new Error("The bridge Chrome did not open its debugging port.");
}

function getDefaultBridgeChromeLaunch(): BridgeChromeLaunch {
  return {
    port: BRIDGE_DEBUG_PORT,
    profileRoot: getBridgeChromeProfileRoot(),
    isVersionReady: isVersionReady,
    launch: startBridgeChromeProcess,
  };
}

function startBridgeChromeProcess(chromeArguments: string[]): void {
  const command = getBridgeChromeCommand(process.platform, chromeArguments);
  const child = spawn(command.command, command.args, {
    detached: true,
    stdio: "ignore",
  });

  child.unref();
}

async function isVersionReady(endpoint: string): Promise<boolean> {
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
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error("Google Chrome was not found.");
}
