// Measures and deletes the cache folders of the bridge Chrome profile.
// It keeps cookies and site storage, so the signed-in sites stay signed in.

import { lstat, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

// Chrome downloads these again when it needs them.
const cacheFolderPaths = [
  "OptGuideOnDeviceModel",
  "OptGuideOnDeviceClassifierModel",
  "optimization_guide_model_store",
  "component_crx_cache",
  "extensions_crx_cache",
  join("Default", "Cache"),
  join("Default", "Code Cache"),
  join("Default", "Service Worker", "CacheStorage"),
];

export interface CacheFolderSize {
  folder: string;
  bytes: number;
}

export async function listCacheFolderSizes(
  profileRoot: string,
): Promise<CacheFolderSize[]> {
  const folderSizes: CacheFolderSize[] = [];

  for (const folder of cacheFolderPaths) {
    const bytes = await measureFolderBytes(join(profileRoot, folder));
    const hasCachedFiles = bytes > 0;

    if (hasCachedFiles) {
      folderSizes.push({ folder, bytes });
    }
  }

  return folderSizes;
}

export async function deleteCacheFolders(
  profileRoot: string,
  folderSizes: readonly CacheFolderSize[],
): Promise<void> {
  for (const folderSize of folderSizes) {
    await rm(join(profileRoot, folderSize.folder), {
      recursive: true,
      force: true,
    });
  }
}

async function measureFolderBytes(folderPath: string): Promise<number> {
  let fileNames: string[] = [];

  try {
    fileNames = await readdir(folderPath, { recursive: true });
  } catch {
    return 0;
  }

  let bytes = 0;

  for (const fileName of fileNames) {
    const fileStats = await lstat(join(folderPath, fileName));

    if (fileStats.isFile()) {
      bytes += fileStats.size;
    }
  }

  return bytes;
}
