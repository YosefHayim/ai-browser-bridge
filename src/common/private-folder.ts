// Creates folders that only the current user can open.
// mkdir applies its mode only to folders it creates, so an older folder is tightened too.

import { chmod, mkdir } from "node:fs/promises";

const ownerOnlyFolderMode = 0o700;

export async function createPrivateFolder(folderPath: string): Promise<void> {
  await mkdir(folderPath, { recursive: true, mode: ownerOnlyFolderMode });
  await chmod(folderPath, ownerOnlyFolderMode);
}
