// Prints a short Chrome and remote-debugging report.
// It uses the same checks as doctor.

import {
  BRIDGE_DEBUG_PORT,
  getBridgePortStatus,
} from "@/browser/bridge-chrome.ts";
import { diagnoseChrome } from "@/browser/chrome-doctor.ts";

export async function runStatus(): Promise<void> {
  const chromeReport = diagnoseChrome();
  const debugPortStatus = await getBridgePortStatus();
  const debugPortLabel = pickDebugPortLabel(debugPortStatus);

  console.log(`Chrome: ${chromeReport.installedVersion ?? "not found"}`);
  console.log(`Bridge Chrome ${BRIDGE_DEBUG_PORT}: ${debugPortLabel}`);
  console.log("Bridge mode: shared Chrome profile, sign in once");
}

function pickDebugPortLabel(debugPortStatus: "ready" | "closed"): string {
  if (debugPortStatus == "ready") {
    return "reachable";
  }

  return "not running";
}
