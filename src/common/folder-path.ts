// Keeps a path that came from a web site inside the folder the user chose.
// A name such as "../../.zshrc" or "/etc/hosts" would otherwise write outside it.

import { isAbsolute, relative, resolve, sep } from "node:path";

// Returns the absolute path of childPath inside folder, or null when it leaves the folder.
// "..notes.txt" is a normal name inside the folder; only ".." as a whole step leaves it.
export function findPathInsideFolder(
  folder: string,
  childPath: string,
): string | null {
  const absoluteFolder = resolve(folder);
  const absoluteChild = resolve(absoluteFolder, childPath);
  const relativeChild = relative(absoluteFolder, absoluteChild);
  const isFolderItself = relativeChild.length == 0;
  const isParentFolder = relativeChild == "..";
  const isAboveFolder = relativeChild.startsWith(`..${sep}`);
  const isOtherRoot = isAbsolute(relativeChild);

  if (isFolderItself || isParentFolder || isAboveFolder || isOtherRoot) {
    return null;
  }

  return absoluteChild;
}
