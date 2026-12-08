// Creates folders that only the current user can open.
// A folder that already exists keeps its mode: it may be the user's own folder,
// and tightening it is not this call's job.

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
  if (isFolderCreated) await chmod(folderPath, ownerOnlyFolderMode);
}
