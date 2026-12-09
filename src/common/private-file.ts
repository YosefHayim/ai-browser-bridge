// Saves a file only its owner can read, and swaps it in whole.
// The words go to a new file beside the target first, so a reader never sees half a file,
// and a link already at the target is replaced instead of followed.
// The new file is flushed to disk before it is swapped in, so a crash leaves
// the old file or the whole new one.

import { randomUUID } from "node:crypto";
import { open, rename, rm } from "node:fs/promises";

const ownerOnlyFileMode = 0o600;

export async function writePrivateFile(
  filePath: string,
  fileWords: string,
): Promise<void> {
  const partialPath = `${filePath}.${randomUUID()}.partial`;

  try {
    const partialFile = await open(partialPath, "wx", ownerOnlyFileMode);

    try {
      await partialFile.writeFile(fileWords);
      await partialFile.sync();
    } finally {
      await partialFile.close();
    }

    await rename(partialPath, filePath);
  } catch (saveFailure) {
    await rm(partialPath, { force: true });
    throw saveFailure;
  }
}
