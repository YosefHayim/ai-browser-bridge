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

  // chrome://inspect remote debugging has no /json/version page. A 404 there
  // is normal once Chrome has written DevToolsActivePort for this port.
  const browserSocket = readPublishedBrowserSocket(port);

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
      "Open chrome://inspect/#remote-debugging and enable remote debugging.",
      "The bridge attaches to the browser websocket Chrome writes for that session.",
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

// Chrome's DevToolsActivePort file is the debug port, then the websocket path.
// "9222\n/devtools/browser/abc" for port 9222 becomes
// "ws://127.0.0.1:9222/devtools/browser/abc". A different port gives nothing.
export function readBrowserSocketAddress(
  fileText: string,
  debugPort: number,
): string | undefined {
  var portText = "";
  var socketPath = "";

  for (const line of fileText.split("\n")) {
    const trimmed = line.trim();

    if (trimmed.length == 0) continue;

    if (portText.length == 0) {
      portText = trimmed;
      continue;
    }

    socketPath = trimmed;
    break;
  }

  const publishedPort = readDecimalPort(portText);
  const isSamePort = publishedPort == debugPort;
  const isBrowserPath = socketPath.startsWith("/");

  if (isSamePort == false) return undefined;
  if (isBrowserPath == false) return undefined;

  return `ws://127.0.0.1:${publishedPort}${socketPath}`;
}

export function readPublishedBrowserSocket(
  debugPort: number,
): string | undefined {
  const directory = chromeUserDataDirectory(process.platform, process.env);

  if (directory == null) return undefined;

  const filePath = join(directory, "DevToolsActivePort");
  let fileText = "";

  try {
    fileText = readFileSync(filePath, "utf8");
  } catch {
    return undefined;
  }

  return readBrowserSocketAddress(fileText, debugPort);
}

export function chromeUserDataDirectory(
  platform: NodeJS.Platform,
  environment: NodeJS.ProcessEnv,
): string | undefined {
  if (platform == "darwin") return macChromeUserDataDirectory(environment);
  if (platform == "win32") return windowsChromeUserDataDirectory(environment);

  return linuxChromeUserDataDirectory(environment);
}

// A debug port is a decimal integer from 1 to 65535.
// "9222" is a port. "9222abc" and "0x10" are not, because Number() would
// accept the hex form.
function readDecimalPort(text: string): number | undefined {
  if (text.length == 0) return undefined;

  for (const character of text) {
    const isDigit = character >= "0" && character <= "9";

    if (isDigit == false) return undefined;
  }

  const port = Number(text);

  if (port < 1) return undefined;
  if (port > 65_535) return undefined;

  return port;
}

function macChromeUserDataDirectory(
  environment: NodeJS.ProcessEnv,
): string | undefined {
  const home = environment["HOME"];

  if (home == null) return undefined;

  return join(home, "Library", "Application Support", "Google", "Chrome");
}

function windowsChromeUserDataDirectory(
  environment: NodeJS.ProcessEnv,
): string | undefined {
  const localAppData = environment["LOCALAPPDATA"];

  if (localAppData == null) return undefined;

  return join(localAppData, "Google", "Chrome", "User Data");
}

function linuxChromeUserDataDirectory(
  environment: NodeJS.ProcessEnv,
): string | undefined {
  const configuredDirectory = environment["CHROME_USER_DATA_DIR"];

  if (configuredDirectory != null) return configuredDirectory;

  const chromeConfigHome = environment["CHROME_CONFIG_HOME"];
  const xdgConfigHome = environment["XDG_CONFIG_HOME"];
  const home = environment["HOME"];
  let configHome = "";

  if (chromeConfigHome != null) {
    configHome = chromeConfigHome;
  } else if (xdgConfigHome != null) {
    configHome = xdgConfigHome;
  } else if (home != null) {
    configHome = join(home, ".config");
  }

  if (configHome.length == 0) return undefined;

  return join(configHome, "google-chrome");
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
