// Prints a short Chrome and remote-debugging report.
// It uses the same checks as doctor.

import {
  bridgeDebugPort,
  readBridgePortStatus,
} from "@/browser/bridge-chrome.ts";
import { diagnoseChrome } from "@/browser/chrome-doctor.ts";

export async function runStatus(): Promise<void> {
  const chromeReport = diagnoseChrome();
  const debugPortStatus = await readBridgePortStatus();
  const debugPortLabel = readDebugPortLabel(debugPortStatus);

  console.log(`Chrome: ${chromeReport.installedVersion ?? "not found"}`);
  console.log(`Bridge Chrome ${bridgeDebugPort}: ${debugPortLabel}`);
  console.log("Bridge mode: shared Chrome profile, sign in once");
}

function readDebugPortLabel(debugPortStatus: "ready" | "closed"): string {
  if (debugPortStatus == "ready") return "reachable";

  return "not running";
}
