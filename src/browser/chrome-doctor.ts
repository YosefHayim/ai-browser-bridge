// Checks whether Chrome is installed and whether remote debugging is ready.
// Chrome 144 inspect mode publishes a browser websocket, not an HTTP version page.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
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
    const installedVersion = getChromeVersion(executablePath);
    const isFound = installedVersion != null;

    if (isFound) return createFoundReport(installedVersion);
  }

  return createMissingReport();
}

export function listChromeExecutablePaths(
  platform: NodeJS.Platform,
  environment: NodeJS.ProcessEnv,
): string[] {
  if (platform == "darwin") return listMacChromeExecutablePaths(environment);
  if (platform == "win32") return listWindowsChromeExecutablePaths(environment);

  return listLinuxChromeExecutablePaths();
}

export async function inspectDebugPort(port: number): Promise<DebugPortStatus> {
  const isPortOpen = await probeDebugPort(port);

  if (isPortOpen == false) return "closed";

  // chrome://inspect remote debugging has no /json/version page. A 404 there
  // is normal once Chrome has written DevToolsActivePort for this port.
  const browserSocket = getPublishedBrowserSocket(port);

  if (browserSocket != null) return "ready";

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

function listMacChromeExecutablePaths(
  environment: NodeJS.ProcessEnv,
): string[] {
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

function listWindowsChromeExecutablePaths(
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

function listLinuxChromeExecutablePaths(): string[] {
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
      "The bridge starts its own Chrome profile.",
      "Sign in to ChatGPT there once. Later commands do not ask for debugging permission.",
    ],
  };
}

function createMissingReport(): ChromeDiagnosticReport {
  return {
    guidanceLines: [
      "Google Chrome was not found in the usual locations.",
      "Install Chrome, then run a bridge command.",
    ],
  };
}

// Chrome's DevToolsActivePort file is the debug port, then the websocket path.
// "9222\n/devtools/browser/abc" for port 9222 becomes
// "ws://127.0.0.1:9222/devtools/browser/abc". A different port gives nothing.
export function pickBrowserSocketAddress(
  activePortFile: string,
  debugPort: number,
): string | undefined {
  var publishedPortDigits = "";
  var socketPath = "";

  for (const line of activePortFile.split("\n")) {
    const trimmed = line.trim();

    if (trimmed.length == 0) continue;

    if (publishedPortDigits.length == 0) {
      publishedPortDigits = trimmed;
      continue;
    }

    socketPath = trimmed;
    break;
  }

  const publishedPort = pickDecimalPort(publishedPortDigits);
  const isSamePort = publishedPort == debugPort;
  const isBrowserPath = socketPath.startsWith("/");

  if (isSamePort == false) return undefined;
  if (isBrowserPath == false) return undefined;

  return `ws://127.0.0.1:${publishedPort}${socketPath}`;
}

export function getPublishedBrowserSocket(
  debugPort: number,
): string | undefined {
  const directory = getChromeUserDataDirectory(process.platform, process.env);

  if (directory == null) return undefined;

  const filePath = join(directory, "DevToolsActivePort");
  let activePortFile = "";

  try {
    activePortFile = readFileSync(filePath, "utf8");
  } catch {
    return undefined;
  }

  return pickBrowserSocketAddress(activePortFile, debugPort);
}

export function getChromeUserDataDirectory(
  platform: NodeJS.Platform,
  environment: NodeJS.ProcessEnv,
): string | undefined {
  if (platform == "darwin") return getMacChromeUserDataDirectory(environment);
  if (platform == "win32")
    return getWindowsChromeUserDataDirectory(environment);

  return getLinuxChromeUserDataDirectory(environment);
}

// A debug port is a decimal integer from 1 to 65535.
// "9222" is a port. "9222abc" and "0x10" are not, because Number() would
// accept the hex form.
function pickDecimalPort(portDigits: string): number | undefined {
  if (portDigits.length == 0) return undefined;

  for (const character of portDigits) {
    const isDigit = character >= "0" && character <= "9";

    if (isDigit == false) return undefined;
  }

  const port = Number(portDigits);

  if (port < 1) return undefined;
  if (port > 65_535) return undefined;

  return port;
}

function getMacChromeUserDataDirectory(
  environment: NodeJS.ProcessEnv,
): string | undefined {
  const home = environment["HOME"];

  if (home == null) return undefined;

  return join(home, "Library", "Application Support", "Google", "Chrome");
}

function getWindowsChromeUserDataDirectory(
  environment: NodeJS.ProcessEnv,
): string | undefined {
  const localAppData = environment["LOCALAPPDATA"];

  if (localAppData == null) return undefined;

  return join(localAppData, "Google", "Chrome", "User Data");
}

function getLinuxChromeUserDataDirectory(
  environment: NodeJS.ProcessEnv,
): string | undefined {
  const configuredDirectory = environment["CHROME_USER_DATA_DIR"];

  if (configuredDirectory != null) return configuredDirectory;

  const chromeConfigHome = environment["CHROME_CONFIG_HOME"];
  const xdgConfigHome = environment["XDG_CONFIG_HOME"];
  const home = environment["HOME"];
  let settingsHome = "";

  if (chromeConfigHome != null) {
    settingsHome = chromeConfigHome;
  } else if (xdgConfigHome != null) {
    settingsHome = xdgConfigHome;
  } else if (home != null) {
    settingsHome = join(home, ".config");
  }

  if (settingsHome.length == 0) return undefined;

  return join(settingsHome, "google-chrome");
}

function getChromeVersion(executablePath: string): string | null {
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
