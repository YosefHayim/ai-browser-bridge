// Creates folders that only the current user can open.
// createPrivateFolder leaves an existing folder alone: it may be the user's own
// folder, and tightening it is not this call's job. createBridgeFolder is for
// the bridge's own state folders, which an older version may have left open.

import { chmod, mkdir } from "node:fs/promises";

const ownerOnlyFolderMode = 0o700;

export async function createPrivateFolder(folderPath: string): Promise<void> {
  // The first folder this call made, or undefined when the path already exists.
  // An existing path that is not a folder makes mkdir throw.
  const firstCreatedFolder = await mkdir(folderPath, {
    recursive: true,
    mode: ownerOnlyFolderMode,
  });
  const isFolderCreated = firstCreatedFolder != null;

  // A strict umask can remove bits from the mode mkdir was given.
  if (isFolderCreated) {
    await chmod(folderPath, ownerOnlyFolderMode);
  }
}

export async function createBridgeFolder(folderPath: string): Promise<void> {
  await mkdir(folderPath, { recursive: true, mode: ownerOnlyFolderMode });
  await chmod(folderPath, ownerOnlyFolderMode);
}
