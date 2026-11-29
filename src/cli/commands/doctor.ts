import { execFileSync } from "node:child_process";
import { defaultDebugPort, diagnoseChrome, inspectDebugPort } from "@/browser/chrome-doctor.ts";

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
  const majorVersionMatch = version.match(/\d+/);
  const majorVersionText = majorVersionMatch?.[0];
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

async function reportDebugPort(): Promise<void> {
  const debugPortStatus = await inspectDebugPort(defaultDebugPort);
  if (debugPortStatus == "ready") {
    console.log(`CDP endpoint ${defaultDebugPort} is reachable.`);
    return;
  }

  if (debugPortStatus == "awaiting-approval") {
    console.log(
      `CDP endpoint ${defaultDebugPort} is listening but not approved. Open chrome://inspect/#remote-debugging and select Allow.`,
    );
    return;
  }

  console.log(
    `CDP endpoint ${defaultDebugPort} is not reachable. Enable chrome://inspect/#remote-debugging and approve the Allow dialog.`,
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
    console.log("ngrok was not found on PATH. Install it before using bridge connect.");
  }
}
