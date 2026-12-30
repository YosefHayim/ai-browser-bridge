// A download never replaces a file that is already there: "deck.zip", then "deck-2.zip".

import { open, rm } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";

// Takes a free name, lets saveFile write or rename onto it, and returns it.
// When saveFile fails, the file that held the name is removed again.
export async function saveAsNewFile(
  wantedPath: string,
  saveFile: (freePath: string) => Promise<void>,
): Promise<string> {
  const freePath = await reserveFreeFilePath(wantedPath);

  try {
    await saveFile(freePath);
  } catch (saveFailure) {
    await rm(freePath, { force: true });
    throw saveFailure;
  }

  return freePath;
}

// Returns the wanted path, or the first numbered one that is free. An empty file
// is left there to hold the name, so two saves at the same moment get two names.
async function reserveFreeFilePath(wantedPath: string): Promise<string> {
  const folder = dirname(wantedPath);
  const extension = extname(wantedPath);
  const nameWithoutExtension = basename(wantedPath, extension);
  let freePath = wantedPath;
  let copyNumber = 2;

  while ((await createFileIfMissing(freePath)) == false) {
    const copyName = `${nameWithoutExtension}-${copyNumber}${extension}`;

    freePath = join(folder, copyName);
    copyNumber += 1;
  }

  return freePath;
}

// Says false when something already has this path.
async function createFileIfMissing(filePath: string): Promise<boolean> {
  try {
    // "wx" looks and creates in one step, so no other save can slip in between.
    const emptyFile = await open(filePath, "wx");

    await emptyFile.close();

    return true;
  } catch (createFailure) {
    const isAlreadyThere =
      createFailure instanceof Error &&
      Reflect.get(createFailure, "code") == "EEXIST";

    if (isAlreadyThere) {
      return false;
    }

    throw createFailure;
  }
}
