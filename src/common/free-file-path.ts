// A download never replaces a file that is already there: "deck.zip", then "deck-2.zip".

import { open } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";

// Returns the wanted path, or the first numbered one that is free. An empty file
// is left there to hold the name, so two saves at the same moment get two names.
// Write or rename the downloaded file over it.
export async function reserveFreeFilePath(wantedPath: string): Promise<string> {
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
