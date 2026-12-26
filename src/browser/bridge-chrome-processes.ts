// Finds and stops the bridge Chrome, the one on the bridge profile and port.
// The everyday Chrome has neither flag, so it is never stopped.

import { execFile } from "node:child_process";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import {
  BRIDGE_DEBUG_PORT,
  getBridgeChromeProfileRoot,
  getBridgePortStatus,
} from "./bridge-chrome.ts";

const runCommand = promisify(execFile);
// A process listing answers in well under a second; a stuck one must not hang the command.
const processListingTimeoutMilliseconds = 10_000;
const largestProcessListingBytes = 16 * 1024 * 1024;
const stopWaitMilliseconds = 10_000;
const stopPollMilliseconds = 250;

export interface BridgeChromeStop {
  stoppedCount: number;
}

export async function stopBridgeChrome(): Promise<BridgeChromeStop> {
  const processList = await listRunningProcesses();
  const processIds = findBridgeChromeProcessIds(
    processList,
    getBridgeChromeProfileRoot(),
    BRIDGE_DEBUG_PORT,
  );

  for (const processId of processIds) {
    process.kill(processId, "SIGTERM");
  }

  const deadline = Date.now() + stopWaitMilliseconds;

  while (Date.now() < deadline) {
    const portStatus = await getBridgePortStatus();
    const isPortClosed = portStatus == "closed";

    if (isPortClosed) {
      return { stoppedCount: processIds.length };
    }

    await setTimeout(stopPollMilliseconds);
  }

  throw new Error("The bridge Chrome is still open on its debugging port.");
}

// Each line is a process id, a space, and that process's command line.
// Only the main Chrome process has both bridge flags; helper processes have --type.
export function findBridgeChromeProcessIds(
  processList: string,
  profileRoot: string,
  port: number,
): number[] {
  const portFlag = `--remote-debugging-port=${port}`;
  const profileFlag = `--user-data-dir=${profileRoot}`;
  const processIds: number[] = [];

  for (const listedLine of processList.split("\n")) {
    const processLine = listedLine.trim();
    const firstSpace = processLine.indexOf(" ");

    if (firstSpace < 0) {
      continue;
    }

    const processId = Number(processLine.slice(0, firstSpace));
    const commandLine = processLine.slice(firstSpace + 1);
    const hasProcessId = Number.isInteger(processId) && processId > 0;
    const hasPortFlag = hasWholeFlag(commandLine, portFlag);
    const hasProfileFlag = hasWholeFlag(commandLine, profileFlag);
    const isHelperProcess = commandLine.includes(" --type=");

    if (
      hasProcessId &&
      hasPortFlag &&
      hasProfileFlag &&
      isHelperProcess == false
    ) {
      processIds.push(processId);
    }
  }

  return processIds;
}

// A flag counts only when it ends at a space or at the end of the line,
// so chrome-profile does not also find chrome-profile-old.
function hasWholeFlag(commandLine: string, flag: string): boolean {
  return commandLine.includes(`${flag} `) || commandLine.endsWith(flag);
}

async function listRunningProcesses(): Promise<string> {
  const isWindows = process.platform == "win32";

  if (isWindows) {
    const listing = await runCommand(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }',
      ],
      {
        timeout: processListingTimeoutMilliseconds,
        maxBuffer: largestProcessListingBytes,
      },
    );

    return listing.stdout;
  }

  const listing = await runCommand("ps", ["ax", "-o", "pid=,command="], {
    timeout: processListingTimeoutMilliseconds,
    maxBuffer: largestProcessListingBytes,
  });

  return listing.stdout;
}
