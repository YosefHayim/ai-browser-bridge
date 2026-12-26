import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { createConnection, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getChromeHoldLocation } from "@/chrome-hold/hold-location.ts";

// A Windows pipe name with the 32-character part made from the hold key.
const holdPipePattern = /^\\\\\.\\pipe\\ai-browser-bridge-[0-9a-f]{32}$/;

describe("getChromeHoldLocation", () => {
  let home: string;

  beforeEach(async () => {
    // A short folder name: macOS limits a socket path to 104 characters.
    home = await mkdtemp(join(tmpdir(), "bh-"));
  });

  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });

  it("uses a socket file in the bridge folder on macOS and Linux", async () => {
    const holdLocation = await getChromeHoldLocation("darwin", home);

    expect(holdLocation.socketPath).toBe(
      join(home, ".ai-browser-bridge", "chrome-hold.sock"),
    );
    expect(holdLocation.holdKey).toHaveLength(32);
  });

  it("uses a named pipe on Windows and keeps the same name and key", async () => {
    const firstLocation = await getChromeHoldLocation("win32", home);
    const secondLocation = await getChromeHoldLocation("win32", home);

    expect(firstLocation.socketPath).toMatch(holdPipePattern);
    expect(secondLocation.socketPath).toBe(firstLocation.socketPath);
    expect(secondLocation.holdKey.equals(firstLocation.holdKey)).toBe(true);
  });

  it("gives every command that starts at once the same key", async () => {
    const startingCommands = Array.from({ length: 20 }, () =>
      getChromeHoldLocation("win32", home),
    );
    const holdLocations = await Promise.all(startingCommands);
    const firstPath = holdLocations[0]?.socketPath;
    const bridgeFiles = await readdir(join(home, ".ai-browser-bridge"));

    for (const holdLocation of holdLocations) {
      expect(holdLocation.socketPath).toBe(firstPath);
    }

    expect(bridgeFiles).toEqual(["hold-key"]);
  });

  it.skipIf(process.platform == "win32")(
    "keeps the hold key readable by this user only",
    async () => {
      await getChromeHoldLocation(process.platform, home);

      const bridgeFolder = await stat(join(home, ".ai-browser-bridge"));
      const holdKeyFile = await stat(
        join(home, ".ai-browser-bridge", "hold-key"),
      );

      expect(bridgeFolder.mode & 0o777).toBe(0o700);
      expect(holdKeyFile.mode & 0o777).toBe(0o600);
    },
  );

  it("refuses a damaged hold key", async () => {
    await getChromeHoldLocation("win32", home);
    await writeFile(join(home, ".ai-browser-bridge", "hold-key"), "short");

    await expect(getChromeHoldLocation("win32", home)).rejects.toThrow(
      "is damaged",
    );
  });

  it("gives an address a server can listen on for this system", async () => {
    const { socketPath } = await getChromeHoldLocation(process.platform, home);
    const server = createServer((socket) => socket.end("ready"));

    await listenOn(server, socketPath);

    try {
      const greeting = await new Promise<string>((resolve, reject) => {
        const caller = createConnection(socketPath);
        let received = "";

        caller.setEncoding("utf8");
        caller.on("data", (chunk: string) => {
          received += chunk;
        });
        caller.on("end", () => resolve(received));
        caller.on("error", reject);
      });

      expect(greeting).toBe("ready");
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

function listenOn(server: Server, path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(path, () => resolve());
  });
}
