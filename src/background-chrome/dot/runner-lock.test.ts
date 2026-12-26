import { writeFileSync } from "node:fs";
import {
  mkdtemp,
  readFile,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
  getDotRunnerLockPath,
  takeDotRunnerLock,
} from "@/background-chrome/dot/runner-lock.ts";

let testFolder = "";

beforeEach(async () => {
  testFolder = await mkdtemp(join(tmpdir(), "bridge-dot-lock-"));
});

afterEach(async () => {
  await rm(testFolder, { recursive: true, force: true });
});

function isEveryProcessAlive(): boolean {
  return true;
}

function isNoProcessAlive(): boolean {
  return false;
}

describe("takeDotRunnerLock", () => {
  test("gives the lock to one runner and refuses the second while the first lives", async () => {
    const firstLock = await takeDotRunnerLock(testFolder);
    const secondLock = await takeDotRunnerLock(testFolder);

    expect(firstLock).not.toBeNull();
    expect(secondLock).toBeNull();
  });

  test("keeps the lock file private and names the process in it", async () => {
    await takeDotRunnerLock(testFolder);

    const lockPath = join(testFolder, "runner.lock");

    expect(await readFile(lockPath, "utf8")).toBe(String(process.pid));

    if (process.platform != "win32") {
      expect((await stat(lockPath)).mode & 0o777).toBe(0o600);
    }
  });

  test("takes over a lock whose process is gone", async () => {
    await writeFile(join(testFolder, "runner.lock"), "999999");

    const lock = await takeDotRunnerLock(testFolder, isNoProcessAlive);

    expect(lock).not.toBeNull();
    expect(await readFile(join(testFolder, "runner.lock"), "utf8")).toBe(
      String(process.pid),
    );
  });

  test("does not take over a lock whose process lives", async () => {
    await writeFile(join(testFolder, "runner.lock"), "999999");

    await expect(
      takeDotRunnerLock(testFolder, isEveryProcessAlive),
    ).resolves.toBeNull();
    expect(await readFile(join(testFolder, "runner.lock"), "utf8")).toBe(
      "999999",
    );
  });

  test("takes over a lock that holds no process id", async () => {
    await writeFile(join(testFolder, "runner.lock"), "not a number");

    await expect(
      takeDotRunnerLock(testFolder, isEveryProcessAlive),
    ).resolves.not.toBeNull();
  });

  test("lets a new runner in after the first lets go", async () => {
    const firstLock = await takeDotRunnerLock(testFolder);

    await firstLock?.release();

    await expect(takeDotRunnerLock(testFolder)).resolves.not.toBeNull();
  });

  test("lets go only of its own lock", async () => {
    const firstLock = await takeDotRunnerLock(testFolder);

    await writeFile(join(testFolder, "runner.lock"), "999999");
    await firstLock?.release();

    expect(await readFile(join(testFolder, "runner.lock"), "utf8")).toBe(
      "999999",
    );
  });

  test("takes over a lock made before the last boot, even when its process id is alive", async () => {
    const lockPath = join(testFolder, "runner.lock");
    const longAgo = new Date("2020-01-01T00:00:00Z");

    // The process id is ours, so it is alive. Only the age shows it is stale.
    await writeFile(lockPath, String(process.pid));
    await utimes(lockPath, longAgo, longAgo);

    const lock = await takeDotRunnerLock(testFolder);

    expect(lock).not.toBeNull();
    expect((await stat(lockPath)).mtimeMs).toBeGreaterThan(longAgo.getTime());
  });

  test("keeps a fresh lock of a live process", async () => {
    await writeFile(join(testFolder, "runner.lock"), String(process.pid));

    await expect(takeDotRunnerLock(testFolder)).resolves.toBeNull();
  });

  test("does not take a lock whose file was just made and is still empty", async () => {
    await writeFile(join(testFolder, "runner.lock"), "");

    await expect(
      takeDotRunnerLock(testFolder, isNoProcessAlive),
    ).resolves.toBeNull();
  });

  test("does not delete a lock that a faster background process made while this one looked", async () => {
    const lockPath = join(testFolder, "runner.lock");

    await writeFile(lockPath, "999999");

    // The faster background process takes over the stale lock while the slower
    // one checks whether the process is alive.
    function checkWhileFasterProcessTakesOver(processId: number): boolean {
      const isStaleHolder = processId == 999999;

      if (isStaleHolder == false) {
        return true;
      }

      writeFileSync(lockPath, "123456");

      return false;
    }

    const slowerLock = await takeDotRunnerLock(
      testFolder,
      checkWhileFasterProcessTakesOver,
    );

    expect(slowerLock).toBeNull();
    expect(await readFile(lockPath, "utf8")).toBe("123456");
  });

  test("names the lock file's path", () => {
    expect(getDotRunnerLockPath("/queue")).toBe(join("/queue", "runner.lock"));
  });
});
