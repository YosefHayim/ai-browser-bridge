// Stops the bridge Chrome and clears its cache folders.
// Cache prune is a dry run until --confirm, and it needs the bridge Chrome closed.

import {
  getBridgeChromeProfileRoot,
  getBridgePortStatus,
} from "@/browser/bridge-chrome.ts";
import { stopBridgeChrome } from "@/browser/bridge-chrome-processes.ts";
import {
  deleteCacheFolders,
  listCacheFolderSizes,
} from "@/browser/chrome-cache.ts";
import type { CliOptionValues } from "../parse-args.ts";

export async function runChromeCommand(
  positionals: readonly string[],
): Promise<void> {
  const isStopCommand = positionals.length == 1 && positionals[0] == "stop";

  if (isStopCommand == false) {
    throw new Error("Use: bridge chrome stop");
  }

  const portStatus = await getBridgePortStatus();
  const isChromeClosed = portStatus == "closed";

  if (isChromeClosed) {
    console.log("The bridge Chrome is not running.");
    return;
  }

  await stopBridgeChrome();
  console.log("Stopped the bridge Chrome.");
}

export async function runCacheCommand(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const isPruneCommand = positionals.length == 1 && positionals[0] == "prune";

  if (isPruneCommand == false) {
    throw new Error("Use: bridge cache prune [--confirm]");
  }

  const profileRoot = getBridgeChromeProfileRoot();
  const folderSizes = await listCacheFolderSizes(profileRoot);
  let totalBytes = 0;

  for (const folderSize of folderSizes) {
    totalBytes += folderSize.bytes;
    console.log(`${describeMegabytes(folderSize.bytes)}  ${folderSize.folder}`);
  }

  const hasNoCache = folderSizes.length == 0;

  if (hasNoCache) {
    console.log("The bridge Chrome cache is already empty.");
    return;
  }

  console.log(`${describeMegabytes(totalBytes)}  total`);

  if (flags.confirm != true) {
    console.log("Dry run. Pass --confirm to delete these folders.");
    return;
  }

  const portStatus = await getBridgePortStatus();
  const isChromeOpen = portStatus == "ready";

  if (isChromeOpen) {
    throw new Error("Stop the bridge Chrome first: bridge chrome stop");
  }

  await deleteCacheFolders(profileRoot, folderSizes);
  console.log("Deleted. Sign-ins and site storage are kept.");
}

function describeMegabytes(bytes: number): string {
  const megabytes = bytes / 1024 / 1024;

  return `${megabytes.toFixed(1)} MB`;
}
