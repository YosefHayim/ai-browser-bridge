// Finds where the background Chrome process listens, and the secret key that
// proves a listener is this user's own.
// macOS and Linux use a socket file in the private bridge folder. Windows has
// no socket files: Node listens on a named pipe there, in one shared list of
// names that every user on the computer can see.
// Older versions use the same names, chrome-hold.sock and hold-key, so an
// upgrade finds the process that is still running.

import { createHmac, randomBytes } from "node:crypto";
import { link, readFile, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createBridgeFolder } from "@/common/private-folder.ts";

export interface SocketLocation {
  socketPath: string;
  socketKey: Buffer;
}

// 32 random bytes written as 64 lower-case hex characters.
const keyPattern = /^[0-9a-f]{64}$/;
const keyBytes = 32;
const ownerOnlyFileMode = 0o600;

export async function getSocketLocation(
  platform: NodeJS.Platform = process.platform,
  home: string = homedir(),
): Promise<SocketLocation> {
  const bridgeFolder = join(home, ".ai-browser-bridge");

  await createBridgeFolder(bridgeFolder);

  const socketKey = await getSocketKey(bridgeFolder);

  if (platform != "win32") {
    // Not chrome.sock: a background process from an older version may still
    // listen there, and it cannot prove itself.
    return { socketPath: join(bridgeFolder, "chrome-hold.sock"), socketKey };
  }

  // Another user can see this name while the background process runs, and could
  // create the pipe after the background process stops. The key proof in
  // key-proof.ts is what stops a command from talking to that pipe; the name
  // only keeps users apart.
  const pipeName = createHmac("sha256", socketKey)
    .update("chrome hold pipe name")
    .digest("hex")
    .slice(0, 32);

  return {
    socketPath: `\\\\.\\pipe\\ai-browser-bridge-${pipeName}`,
    socketKey,
  };
}

// The key file is only as private as the folder it is in. On Windows, chmod
// does not limit other users, so the key relies on the user's own profile
// folder being closed to other users, as it is by default.
async function getSocketKey(bridgeFolder: string): Promise<Buffer> {
  const keyPath = join(bridgeFolder, "hold-key");
  const newKey = randomBytes(keyBytes).toString("hex");
  const unfinishedKeyPath = join(
    bridgeFolder,
    `hold-key.${randomBytes(8).toString("hex")}.part`,
  );

  // The key is written in full under a name of its own, then linked into
  // place. link fails when the key already exists, so two commands that start
  // together keep one key, and neither can read a half-written one.
  await writeFile(unfinishedKeyPath, newKey, {
    flag: "wx",
    mode: ownerOnlyFileMode,
  });

  try {
    await link(unfinishedKeyPath, keyPath);
  } catch (error) {
    const isAlreadyKeyed =
      error instanceof Error && "code" in error && error.code == "EEXIST";

    if (!isAlreadyKeyed) {
      throw error;
    }
  } finally {
    await unlink(unfinishedKeyPath);
  }

  const savedKey = (await readFile(keyPath, "utf8")).trim();
  const isSavedKeyValid = keyPattern.test(savedKey);

  if (!isSavedKeyValid) {
    throw new Error(
      `The background Chrome key in ${keyPath} is damaged. Delete that file and run the command again.`,
    );
  }

  return Buffer.from(savedKey, "hex");
}
