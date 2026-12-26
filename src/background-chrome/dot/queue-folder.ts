// The checks on the queue's folder and on the files read from it.

import { lstat, readFile } from "node:fs/promises";
import { createBridgeFolder } from "@/common/private-folder.ts";

// A file that is larger is never read. The answer limit plus the escapes JSON
// adds stay well below it.
const largestTaskFileBytes = 8 * 1024 * 1024;

// Makes the folder if it is missing. The folder must be a real folder, and
// only its owner can open it.
export async function prepareDotQueueFolder(folder: string): Promise<void> {
  await requireRealFolder(folder);
  await createBridgeFolder(folder);
}

// The folder must be a real folder. A link in its place could point the saves
// somewhere else, and chmod would follow it.
async function requireRealFolder(folder: string): Promise<void> {
  let folderStats: Awaited<ReturnType<typeof lstat>>;

  try {
    folderStats = await lstat(folder);
  } catch (error: unknown) {
    const isMissing =
      error instanceof Error && "code" in error && error.code == "ENOENT";

    if (isMissing) {
      return;
    }

    throw error;
  }

  if (folderStats.isDirectory()) {
    return;
  }

  throw new Error(
    "The Dot queue folder is not a real folder. It was not used.",
  );
}

// A link, a device, or a huge file is never read.
export async function readTrustedFile(
  filePath: string,
): Promise<string | null> {
  let fileStats: Awaited<ReturnType<typeof lstat>>;

  try {
    fileStats = await lstat(filePath);
  } catch {
    return null;
  }

  const isRegularFile = fileStats.isFile();
  const isSmallEnough = fileStats.size <= largestTaskFileBytes;

  if (isRegularFile == false) {
    return null;
  }

  if (isSmallEnough == false) {
    return null;
  }

  return await readFile(filePath, "utf8");
}
