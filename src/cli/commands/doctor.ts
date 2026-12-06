// Prints whether the bridge Chrome and ngrok are ready.
// A closed bridge port means the next command starts that Chrome.

import { execFileSync } from "node:child_process";
import {
  BRIDGE_DEBUG_PORT,
  getBridgePortStatus,
} from "@/browser/bridge-chrome.ts";
import { diagnoseChrome } from "@/browser/chrome-doctor.ts";

export async function runDoctor(): Promise<void> {
  const chromeReport = diagnoseChrome();

  for (const line of chromeReport.guidanceLines) console.log(line);

  await reportDebugPort();
  reportNgrok();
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

function reportNgrok(): void {
  try {
    const version = execFileSync("ngrok", ["version"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();

    console.log(`ngrok found: ${version}`);
  } catch {
    console.log(
      "ngrok was not found on PATH. Install it before using bridge connect.",
    );
  }
}
