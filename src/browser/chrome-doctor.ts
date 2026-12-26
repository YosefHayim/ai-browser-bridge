// Checks whether Chrome is installed and gives setup guidance.

import { execFileSync } from "node:child_process";
import { join } from "node:path";

export interface ChromeDiagnosticReport {
  installedVersion?: string;
  guidanceLines: string[];
}

export function diagnoseChrome(
  executablePaths = listChromeExecutablePaths(process.platform, process.env),
): ChromeDiagnosticReport {
  for (const executablePath of executablePaths) {
    const installedVersion = getChromeVersion(executablePath);
    const isFound = installedVersion != null;

    if (isFound) {
      return createFoundReport(installedVersion);
    }
  }

  return createMissingReport();
}

export function listChromeExecutablePaths(
  platform: NodeJS.Platform,
  environment: NodeJS.ProcessEnv,
): string[] {
  if (platform == "darwin") {
    return listMacChromeExecutablePaths(environment);
  }

  if (platform == "win32") {
    return listWindowsChromeExecutablePaths(environment);
  }

  return listLinuxChromeExecutablePaths();
}

function listMacChromeExecutablePaths(
  environment: NodeJS.ProcessEnv,
): string[] {
  const systemPath =
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const home = environment["HOME"];

  if (home == null) {
    return [systemPath];
  }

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

  const windowsLocalAppFolder = environment["LOCALAPPDATA"];

  if (windowsLocalAppFolder != null) {
    executablePaths.push(
      join(
        windowsLocalAppFolder,
        "Google",
        "Chrome",
        "Application",
        "chrome.exe",
      ),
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
