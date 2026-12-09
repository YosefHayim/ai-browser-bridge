// Makes sure only one Chrome hold runs the Dot queue at a time. An upgrade can
// start a new hold while an older one is still alive, and two runners would
// send the same task twice. The lock is a file made with "wx", which fails when
// the file exists, and it holds the process id of its owner.

import { open, readFile, rm } from "node:fs/promises";
import { join } from "node:path";

const ownerOnlyFileMode = 0o600;
const lockFileName = "runner.lock";

export interface DotRunnerLock {
  release(): Promise<void>;
}

export type ProcessChecker = (processId: number) => boolean;

// Returns the lock, or null when a live process already holds it. A lock left
// by a process that is gone is taken over.
export async function takeDotRunnerLock(
  folder: string,
  isProcessAlive: ProcessChecker = isProcessRunning,
): Promise<DotRunnerLock | null> {
  const lockPath = join(folder, lockFileName);
  const attemptCount = 2;

  for (let attempt = 0; attempt < attemptCount; attempt += 1) {
    const hasCreatedLock = await createLockFile(lockPath);

    if (hasCreatedLock) return createLock(lockPath);

    const holderProcessId = await getHolderProcessId(lockPath);
    const isHolderAlive =
      holderProcessId != null && isProcessAlive(holderProcessId);

    if (isHolderAlive) return null;

    await rm(lockPath, { force: true });
  }

  return null;
}

async function createLockFile(lockPath: string): Promise<boolean> {
  try {
    const lockFile = await open(lockPath, "wx", ownerOnlyFileMode);

    try {
      await lockFile.writeFile(String(process.pid));
    } finally {
      await lockFile.close();
    }

    return true;
  } catch (error: unknown) {
    const isLockTaken =
      error instanceof Error && "code" in error && error.code == "EEXIST";

    if (isLockTaken) return false;

    throw error;
  }
}

async function getHolderProcessId(lockPath: string): Promise<number | null> {
  let lockWords: string;

  try {
    lockWords = await readFile(lockPath, "utf8");
  } catch {
    return null;
  }

  const processId = Number(lockWords.trim());
  const isProcessId = Number.isInteger(processId) && processId > 0;

  if (isProcessId == false) return null;

  return processId;
}

function createLock(lockPath: string): DotRunnerLock {
  return {
    async release(): Promise<void> {
      const holderProcessId = await getHolderProcessId(lockPath);
      const isOurLock = holderProcessId == process.pid;

      if (isOurLock) await rm(lockPath, { force: true });
    },
  };
}

// Signal 0 only asks whether the process exists. A process that exists but is
// not ours answers EPERM, and still counts as running.
function isProcessRunning(processId: number): boolean {
  try {
    process.kill(processId, 0);

    return true;
  } catch (error: unknown) {
    const isNotPermitted =
      error instanceof Error && "code" in error && error.code == "EPERM";

    return isNotPermitted;
  }
}
