// Prints whether Chrome remote debugging and ngrok are ready.
// It reports a closed port and a port that is waiting for approval as different problems.

import { execFileSync } from "node:child_process";
import {
  defaultDebugPort,
  diagnoseChrome,
  inspectDebugPort,
} from "@/browser/chrome-doctor.ts";

export async function runDoctor(): Promise<void> {
  const chromeReport = diagnoseChrome();

  for (const line of chromeReport.guidanceLines) console.log(line);

  reportChromeVersion(chromeReport.installedVersion);
  await reportDebugPort();
  reportNgrok();
}

function reportChromeVersion(version: string | undefined): void {
  if (version == null) return;

  // The first digit run in `--version` is the major version, for example "Chrome 158.0...".
  const majorVersionText = firstDigitRun(version);

  if (majorVersionText == null) return;

  const majorVersion = Number(majorVersionText);

  // Chrome 144+ is the first version that allows remote debugging on the signed-in profile.
  const minimumSignedInChromeVersion = 144;
  const isUnsupported = majorVersion < minimumSignedInChromeVersion;

  if (isUnsupported) {
    console.log(
      `Chrome ${minimumSignedInChromeVersion}+ is required to reuse the running signed-in profile.`,
    );
  }
}

// The first group of digits in a version line.
// "Google Chrome 158.0.1" gives "158". A line with no digits gives nothing.
function firstDigitRun(version: string): string | undefined {
  var digits = "";
  var started = false;

  for (const character of version) {
    const digit = character >= "0" && character <= "9";

    if (digit) {
      digits += character;
      started = true;
      continue;
    }

    if (started) return digits;
  }

  if (digits.length == 0) return undefined;

  return digits;
}

async function reportDebugPort(): Promise<void> {
  const debugPortStatus = await inspectDebugPort(defaultDebugPort);
  if (debugPortStatus == "ready") {
    console.log(`CDP endpoint ${defaultDebugPort} is reachable.`);
    return;
  }

  if (debugPortStatus == "awaiting-approval") {
    console.log(
      `CDP endpoint ${defaultDebugPort} is listening, but Chrome has not published a browser websocket. Leave chrome://inspect/#remote-debugging enabled.`,
    );
    return;
  }

  console.log(
    `CDP endpoint ${defaultDebugPort} is not reachable. Enable remote debugging at chrome://inspect/#remote-debugging.`,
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
