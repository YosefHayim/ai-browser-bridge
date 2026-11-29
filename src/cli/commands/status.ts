import { diagnoseChrome, probeDebugPort } from "@/browser/chrome-doctor.ts";

export async function runStatus(): Promise<void> {
  // Chrome's conventional remote-debugging port.
  const debugPort = 9222;
  const chromeReport = diagnoseChrome();
  const isDebugPortOpen = await probeDebugPort(debugPort);
  const debugPortLabel = readDebugPortLabel(isDebugPortOpen);

  console.log(`Chrome: ${chromeReport.installedVersion ?? "not found"}`);
  console.log(`CDP ${debugPort}: ${debugPortLabel}`);
  console.log("Bridge mode: existing Chrome profile, no login command");
}

function readDebugPortLabel(isDebugPortOpen: boolean): string {
  if (isDebugPortOpen) return "reachable";
  return "not reachable";
}
