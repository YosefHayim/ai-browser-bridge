// Makes sure only one background Chrome process runs the Dot queue at a time.
// An upgrade can start a new background process while an older one is still
// alive, and two runners would send the same task twice. The lock is a file
// made with "wx", which fails when the file exists, and it holds the process id
// of its owner.

import { open, readFile, rm, stat } from "node:fs/promises";
import { uptime } from "node:os";
import { join } from "node:path";

const ownerOnlyFileMode = 0o600;
const lockFileName = "runner.lock";
// A lock file with no words in it was just made, and its owner is about to
// write its process id. It is old only after this long.
const EMPTY_LOCK_GRACE_MILLISECONDS = 5_000;

export interface DotRunnerLock {
  release(): Promise<void>;
}

export type ProcessChecker = (processId: number) => boolean;

interface LockHolder {
  processId: number | null;
  hasWords: boolean;
  modifiedAt: number;
}

export function getDotRunnerLockPath(folder: string): string {
  return join(folder, lockFileName);
}

// Returns the lock, or null when a live process already holds it. A lock left
// by a process that is gone is taken over. A lock older than the last boot of
// this computer is stale too, because its process id may now belong to another
// program.
export async function takeDotRunnerLock(
  folder: string,
  isProcessAlive: ProcessChecker = isProcessRunning,
  bootedAt: number = Date.now() - uptime() * 1000,
): Promise<DotRunnerLock | null> {
  const lockPath = getDotRunnerLockPath(folder);
  const attemptCount = 3;

  for (let attempt = 0; attempt < attemptCount; attempt += 1) {
    const hasCreatedLock = await createLockFile(lockPath);

    if (hasCreatedLock) {
      return createLock(lockPath);
    }

    const holder = await getHolder(lockPath);

    // The lock was let go between the two steps. Try to make it again.
    if (holder == null) {
      continue;
    }

    const isHolderAlive =
      holder.processId != null && isProcessAlive(holder.processId);
    const isLockFromBeforeBoot = holder.modifiedAt < bootedAt;
    const isLockJustMade =
      holder.hasWords == false &&
      Date.now() - holder.modifiedAt < EMPTY_LOCK_GRACE_MILLISECONDS;
    const isLockStale =
      isLockFromBeforeBoot ||
      (isHolderAlive == false && isLockJustMade == false);

    if (isLockStale == false) {
      return null;
    }

    // Two background processes can both see the same stale lock. The slower one
    // must not delete the lock the faster one just made, so the lock is read
    // again and removed only when it is still the same one. A small gap remains
    // between that read and the removal. It needs two background processes to
    // start in the same moment, and the second then fails on the lock file of
    // the first.
    const holderNow = await getHolder(lockPath);
    const isSameLock =
      holderNow != null &&
      holderNow.processId == holder.processId &&
      holderNow.modifiedAt == holder.modifiedAt;

    if (isSameLock == false) {
      continue;
    }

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

    if (isLockTaken) {
      return false;
    }

    throw error;
  }
}

async function getHolder(lockPath: string): Promise<LockHolder | null> {
  let lockWords: string;
  let modifiedAt: number;

  try {
    lockWords = await readFile(lockPath, "utf8");
    modifiedAt = (await stat(lockPath)).mtimeMs;
  } catch {
    return null;
  }

  const trimmedWords = lockWords.trim();
  const processId = Number(trimmedWords);
  const isProcessId = Number.isInteger(processId) && processId > 0;

  let holderProcessId: number | null = null;

  if (isProcessId) {
    holderProcessId = processId;
  }

  return {
    processId: holderProcessId,
    hasWords: trimmedWords.length > 0,
    modifiedAt,
  };
}

function createLock(lockPath: string): DotRunnerLock {
  return {
    async release(): Promise<void> {
      const holder = await getHolder(lockPath);
      const isOurLock = holder?.processId == process.pid;

      if (isOurLock) {
        await rm(lockPath, { force: true });
      }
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
