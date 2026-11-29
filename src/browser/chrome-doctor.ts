import { execFileSync } from "node:child_process";
import { join } from "node:path";

export interface ChromeDiagnosticReport {
  installedVersion?: string;
  guidanceLines: string[];
}

export function diagnoseChrome(): ChromeDiagnosticReport {
  const executablePaths = listChromeExecutablePaths(process.platform, process.env);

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

export async function probeDebugPort(port: number): Promise<boolean> {
  const probeTimeoutMilliseconds = 1_500;

  try {
    const versionReply = await fetch(`http://127.0.0.1:${port}/json/version`, {
      signal: AbortSignal.timeout(probeTimeoutMilliseconds),
    });
    return versionReply.ok;
  } catch {
    return false;
  }
}

function macChromeExecutablePaths(environment: NodeJS.ProcessEnv): string[] {
  const systemPath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const home = environment.HOME;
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

function windowsChromeExecutablePaths(environment: NodeJS.ProcessEnv): string[] {
  const executablePaths: string[] = [];
  const programFiles = environment.PROGRAMFILES;
  if (programFiles != null) {
    executablePaths.push(join(programFiles, "Google", "Chrome", "Application", "chrome.exe"));
  }

  const programFilesX86 = environment["PROGRAMFILES(X86)"];
  if (programFilesX86 != null) {
    executablePaths.push(join(programFilesX86, "Google", "Chrome", "Application", "chrome.exe"));
  }

  const localAppData = environment.LOCALAPPDATA;
  if (localAppData != null) {
    executablePaths.push(join(localAppData, "Google", "Chrome", "Application", "chrome.exe"));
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
