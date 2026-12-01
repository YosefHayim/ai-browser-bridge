// Checks whether Chrome is installed and whether remote debugging is ready.
// It tells a closed port apart from one that is waiting for the Allow dialog.

import { execFileSync } from "node:child_process";
import { connect } from "node:net";
import { join } from "node:path";

// Chrome's conventional remote-debugging port, used by doctor, status and CDP attach.
export const defaultDebugPort = 9222;

export type DebugPortStatus = "closed" | "awaiting-approval" | "ready";

export interface ChromeDiagnosticReport {
  installedVersion?: string;
  guidanceLines: string[];
}

export function diagnoseChrome(): ChromeDiagnosticReport {
  const executablePaths = listChromeExecutablePaths(
    process.platform,
    process.env,
  );

  for (const executablePath of executablePaths) {
    const installedVersion = readChromeVersion(executablePath);
    const isFound = installedVersion != null;

    if (isFound) return createFoundReport(installedVersion);
  }

  return createMissingReport();
}

export function listChromeExecutablePaths(
  platform: NodeJS.Platform,
  environment: NodeJS.ProcessEnv,
): string[] {
  if (platform == "darwin") return macChromeExecutablePaths(environment);
  if (platform == "win32") return windowsChromeExecutablePaths(environment);

  return linuxChromeExecutablePaths();
}

export async function inspectDebugPort(port: number): Promise<DebugPortStatus> {
  const isPortOpen = await probeDebugPort(port);

  if (isPortOpen == false) return "closed";

  const cdpProbeTimeoutMilliseconds = 1_500;
  const versionUrl = `http://127.0.0.1:${port}/json/version`;

  try {
    const versionReply = await fetch(versionUrl, {
      signal: AbortSignal.timeout(cdpProbeTimeoutMilliseconds),
    });
    const isReady = versionReply.ok;

    await versionReply.arrayBuffer();

    if (isReady) return "ready";
  } catch {
    return "awaiting-approval";
  }

  return "awaiting-approval";
}

export async function probeDebugPort(port: number): Promise<boolean> {
  const probeTimeoutMilliseconds = 1_500;

  return await new Promise<boolean>(finishProbe);

  function finishProbe(finish: (isOpen: boolean) => void): void {
    const socket = connect({ host: "127.0.0.1", port });
    let isSettled = false;

    socket.setTimeout(probeTimeoutMilliseconds);
    socket.once("connect", reportOpen);
    socket.once("timeout", reportClosed);
    socket.once("error", reportClosed);

    function reportOpen(): void {
      settle(true);
    }

    function reportClosed(): void {
      settle(false);
    }

    function settle(isOpen: boolean): void {
      const isAlreadySettled = isSettled;

      if (isAlreadySettled) return;

      isSettled = true;
      socket.destroy();

      finish(isOpen);
    }
  }
}

function macChromeExecutablePaths(environment: NodeJS.ProcessEnv): string[] {
  const systemPath =
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const home = environment["HOME"];

  if (home == null) return [systemPath];

  const userPath = join(
    home,
    "Applications",
    "Google Chrome.app",
    "Contents",
    "MacOS",
    "Google Chrome",
  );

  return [systemPath, userPath];
}

function windowsChromeExecutablePaths(
  environment: NodeJS.ProcessEnv,
): string[] {
  const executablePaths: string[] = [];
  const programFiles = environment["PROGRAMFILES"];
  if (programFiles != null) {
    executablePaths.push(
      join(programFiles, "Google", "Chrome", "Application", "chrome.exe"),
    );
  }

  const programFilesX86 = environment["PROGRAMFILES(X86)"];
  if (programFilesX86 != null) {
    executablePaths.push(
      join(programFilesX86, "Google", "Chrome", "Application", "chrome.exe"),
    );
  }

  const localAppData = environment["LOCALAPPDATA"];
  if (localAppData != null) {
    executablePaths.push(
      join(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
    );
  }

  return executablePaths;
}

function linuxChromeExecutablePaths(): string[] {
  return [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chrome",
    "/usr/local/bin/google-chrome",
    "/opt/google/chrome/chrome",
  ];
}

function createFoundReport(installedVersion: string): ChromeDiagnosticReport {
  return {
    installedVersion,
    guidanceLines: [
      `${installedVersion} found.`,
      "Open chrome://inspect/#remote-debugging, enable remote debugging,",
      "and approve Chrome's Allow dialog when the bridge connects.",
    ],
  };
}

function createMissingReport(): ChromeDiagnosticReport {
  return {
    guidanceLines: [
      "Google Chrome was not found in the usual locations.",
      "Install Chrome, start it normally, then open chrome://inspect/#remote-debugging.",
    ],
  };
}

function readChromeVersion(executablePath: string): string | null {
  const versionProbeTimeoutMilliseconds = 5_000;

  try {
    return execFileSync(executablePath, ["--version"], {
      encoding: "utf8",
      timeout: versionProbeTimeoutMilliseconds,
    }).trim();
  } catch {
    return null;
  }
}
