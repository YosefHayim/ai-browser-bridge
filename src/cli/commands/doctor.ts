// Prints whether the bridge Chrome is ready.
// A closed bridge port means the next command starts that Chrome.

import {
  BRIDGE_DEBUG_PORT,
  getBridgePortStatus,
} from "@/browser/bridge-chrome.ts";
import { diagnoseChrome } from "@/browser/chrome-doctor.ts";

export async function runDoctor(): Promise<void> {
  const chromeReport = diagnoseChrome();

  for (const line of chromeReport.guidanceLines) {
    console.log(line);
  }

  await reportDebugPort();
}

async function reportDebugPort(): Promise<void> {
  const debugPortStatus = await getBridgePortStatus();

  if (debugPortStatus == "ready") {
    console.log(`Bridge Chrome on ${BRIDGE_DEBUG_PORT} is ready.`);
    return;
  }

  console.log(
    `Bridge Chrome on ${BRIDGE_DEBUG_PORT} is not running. The next command starts it. Sign in to ChatGPT there once.`,
  );
}
