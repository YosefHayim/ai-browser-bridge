import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { takeDotRunnerLock } from "./dot-runner-lock.ts";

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
});
