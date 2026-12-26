// Lets the background Chrome process notice that the package on disk is newer
// than the code it started with, so `npm i -g` upgrades take effect.

import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packageName = "ai-browser-bridge";
// The reply a background process sends instead of running a call when it is out
// of date.
export const processOutdatedMessage =
  "The background Chrome process is out of date.";

// Source files sit in src/background-chrome and built files in dist, so walk up
// from the running file to the first package.json that names this package.
export async function getInstalledPackageVersion(
  startFileUrl: string = import.meta.url,
): Promise<string | null> {
  let folder = dirname(fileURLToPath(startFileUrl));

  for (let step = 0; step < 5; step += 1) {
    const version = await readPackageVersion(join(folder, "package.json"));

    if (version != null) {
      return version;
    }

    folder = dirname(folder);
  }

  return null;
}

// A version that cannot be read right now, such as during an upgrade, never
// counts as a change.
export function isProcessOutdated(
  startedVersion: string | null,
  installedVersion: string | null,
): boolean {
  if (startedVersion == null) {
    return false;
  }

  if (installedVersion == null) {
    return false;
  }

  return startedVersion != installedVersion;
}

async function readPackageVersion(packageFile: string): Promise<string | null> {
  let packageText: string;

  try {
    packageText = await readFile(packageFile, "utf8");
  } catch {
    return null;
  }

  let fields: unknown;

  try {
    fields = JSON.parse(packageText);
  } catch {
    return null;
  }

  if (typeof fields != "object" || fields == null) {
    return null;
  }

  const isThisPackage = Reflect.get(fields, "name") == packageName;

  if (!isThisPackage) {
    return null;
  }

  const version = Reflect.get(fields, "version");

  if (typeof version == "string") {
    return version;
  }

  return null;
}
