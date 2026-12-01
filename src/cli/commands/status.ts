// Prints a short Chrome and remote-debugging report.
// It uses the same checks as doctor.

import {
  type DebugPortStatus,
  defaultDebugPort,
  diagnoseChrome,
  inspectDebugPort,
} from "@/browser/chrome-doctor.ts";

export async function runStatus(): Promise<void> {
  const chromeReport = diagnoseChrome();
  const debugPortStatus = await inspectDebugPort(defaultDebugPort);
  const debugPortLabel = readDebugPortLabel(debugPortStatus);

  console.log(`Chrome: ${chromeReport.installedVersion ?? "not found"}`);
  console.log(`CDP ${defaultDebugPort}: ${debugPortLabel}`);
  console.log("Bridge mode: existing Chrome profile, no login command");
}

function readDebugPortLabel(debugPortStatus: DebugPortStatus): string {
  if (debugPortStatus == "ready") return "reachable";
  if (debugPortStatus == "awaiting-approval")
    return "listening, browser websocket not published";

  return "not reachable";
}
