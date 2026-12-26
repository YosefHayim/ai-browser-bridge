// The background process runs in its own folder, not the one the user is in.
// A folder the user typed is made absolute here, before it is sent there.

import { resolve } from "node:path";

export function makeFolderWordAbsolute(
  commandWords: readonly string[],
  folderPosition: number,
): readonly string[] {
  const folder = commandWords[folderPosition]?.trim();

  if (folder == null || folder.length == 0) {
    return commandWords;
  }

  const wordsBefore = commandWords.slice(0, folderPosition);
  const wordsAfter = commandWords.slice(folderPosition + 1);

  return [...wordsBefore, resolve(folder), ...wordsAfter];
}
