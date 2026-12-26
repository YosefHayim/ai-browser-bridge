import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, test } from "vitest";
import {
  openHoldSocket,
  sendHoldCallToCurrentHold,
} from "@/chrome-hold/chrome-hold.ts";
import {
  getInstalledPackageVersion,
  isHoldOutdated,
} from "@/chrome-hold/hold-version.ts";

describe("isHoldOutdated", () => {
  test("is true when the package on disk has another version", () => {
    expect(isHoldOutdated("0.9.1", "0.10.0")).toBe(true);
  });

  test("is false when the versions match", () => {
    expect(isHoldOutdated("0.9.1", "0.9.1")).toBe(false);
  });

  test("is false when a version cannot be read", () => {
    expect(isHoldOutdated(null, "0.9.1")).toBe(false);
    expect(isHoldOutdated("0.9.1", null)).toBe(false);
  });
});

describe("getInstalledPackageVersion", () => {
  test("reads the version of the package above the running file", async () => {
    const packageFolder = await mkdtemp(join(tmpdir(), "hold-version-"));

    try {
      await mkdir(join(packageFolder, "dist"));
      await writeFile(
        join(packageFolder, "package.json"),
        JSON.stringify({ name: "ai-browser-bridge", version: "1.2.3" }),
      );
      const builtFile = pathToFileURL(join(packageFolder, "dist", "hold.mjs"));

      await expect(getInstalledPackageVersion(builtFile.href)).resolves.toBe(
        "1.2.3",
      );
    } finally {
      await rm(packageFolder, { recursive: true, force: true });
    }
  });

  test("reads this repository's own version when run from source", async () => {
    const version = await getInstalledPackageVersion();

    expect(version).toMatch(/^\d+\.\d+\.\d+/);
  });
});

describe("sendHoldCallToCurrentHold", () => {
  test("sends the call again to a fresh hold after an outdated answer", async () => {
    const folder = await mkdtemp(join(tmpdir(), "hold-restart-"));
    const outdatedPath = join(folder, "old.sock");
    const freshPath = join(folder, "new.sock");
    const heardCalls: string[] = [];
    const outdatedHold = createServer(function answerOutdated(connection) {
      connection.once("data", function sendOutdated(chunk) {
        heardCalls.push(`old:${String(chunk).trim()}`);
        connection.end(`${JSON.stringify({ holdOutdated: true })}\n`);
      });
    });
    const freshHold = createServer(function answerFresh(connection) {
      connection.once("data", function sendReply(chunk) {
        heardCalls.push(`new:${String(chunk).trim()}`);
        connection.end(`${JSON.stringify({ result: "done" })}\n`);
      });
    });

    await listen(outdatedHold, outdatedPath);
    await listen(freshHold, freshPath);

    try {
      const outdatedSocket = await openHoldSocket(outdatedPath);

      if (outdatedSocket == null) {
        throw new Error("No socket.");
      }

      async function openFreshSocket() {
        const freshSocket = await openHoldSocket(freshPath);

        if (freshSocket == null) {
          throw new Error("No socket.");
        }

        return freshSocket;
      }

      const heldMessage = await sendHoldCallToCurrentHold(
        outdatedSocket,
        { kind: "ping" },
        undefined,
        openFreshSocket,
      );

      expect(heldMessage).toBe("done");
      expect(heardCalls).toEqual([
        'old:{"kind":"ping"}',
        'new:{"kind":"ping"}',
      ]);
    } finally {
      outdatedHold.close();
      freshHold.close();
      await rm(folder, { recursive: true, force: true });
    }
  });

  test("does not retry a hold error that is not about its age", async () => {
    const folder = await mkdtemp(join(tmpdir(), "hold-restart-"));
    const holdPath = join(folder, "hold.sock");
    const failingHold = createServer(function answerFailure(connection) {
      connection.once("data", function sendFailure() {
        connection.end(`${JSON.stringify({ error: "Chrome is closed." })}\n`);
      });
    });

    await listen(failingHold, holdPath);

    try {
      const socket = await openHoldSocket(holdPath);

      if (socket == null) {
        throw new Error("No socket.");
      }

      async function neverOpenFreshSocket(): Promise<never> {
        throw new Error("A fresh hold should not start.");
      }

      await expect(
        sendHoldCallToCurrentHold(
          socket,
          { kind: "ping" },
          undefined,
          neverOpenFreshSocket,
        ),
      ).rejects.toThrow("Chrome is closed.");
    } finally {
      failingHold.close();
      await rm(folder, { recursive: true, force: true });
    }
  });
});

function listen(server: Server, path: string): Promise<void> {
  return new Promise((resolve) => {
    server.listen(path, resolve);
  });
}
