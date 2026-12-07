// Finds the local address where the Chrome hold listens.
// macOS and Linux use a socket file in the private bridge folder. Windows has
// no socket files: Node listens on a named pipe there, in one shared list of
// names that every user on the computer can see.

import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createPrivateFolder } from "@/common/private-folder.ts";

// 16 random bytes written as 32 lower-case hex characters.
const pipeNamePattern = /^[0-9a-f]{32}$/;
const ownerOnlyFileMode = 0o600;

export async function getChromeHoldSocketPath(
  platform: NodeJS.Platform = process.platform,
  home: string = homedir(),
): Promise<string> {
  const bridgeFolder = join(home, ".ai-browser-bridge");

  await createPrivateFolder(bridgeFolder);

  if (platform != "win32") return join(bridgeFolder, "chrome.sock");

  const pipeName = await getHoldPipeName(bridgeFolder);

  return `\\\\.\\pipe\\ai-browser-bridge-${pipeName}`;
}

// Another user could create a pipe with a name they can guess before the hold
// starts, and then read every prompt. The random part is kept in the user's
// own profile, which other users cannot read, so they cannot guess the name.
async function getHoldPipeName(bridgeFolder: string): Promise<string> {
  const pipeNamePath = join(bridgeFolder, "hold-pipe-name");
  const newPipeName = randomBytes(16).toString("hex");

  try {
    // "wx" fails when the file exists, so two commands that start together
    // keep the name the first one wrote.
    await writeFile(pipeNamePath, newPipeName, {
      flag: "wx",
      mode: ownerOnlyFileMode,
    });
    return newPipeName;
  } catch (error) {
    const isAlreadyNamed =
      error instanceof Error && "code" in error && error.code == "EEXIST";

    if (!isAlreadyNamed) throw error;
  }

  const savedPipeName = (await readFile(pipeNamePath, "utf8")).trim();
  const isSavedPipeNameValid = pipeNamePattern.test(savedPipeName);

  if (!isSavedPipeNameValid) {
    throw new Error(
      `The Chrome hold pipe name in ${pipeNamePath} is damaged. Delete that file and run the command again.`,
    );
  }

  return savedPipeName;
}
