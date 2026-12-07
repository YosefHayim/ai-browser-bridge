// Saves a file only its owner can read, and swaps it in whole.
// The words go to a new file beside the target first, so a reader never sees half a file,
// and a link already at the target is replaced instead of followed.

import { randomUUID } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";

const ownerOnlyFileMode = 0o600;

export async function writePrivateFile(
  filePath: string,
  fileWords: string,
): Promise<void> {
  const partialPath = `${filePath}.${randomUUID()}.partial`;

  try {
    await writeFile(partialPath, fileWords, {
      flag: "wx",
      mode: ownerOnlyFileMode,
    });
    await rename(partialPath, filePath);
  } catch (saveFailure) {
    await rm(partialPath, { force: true });
    throw saveFailure;
  }
}
