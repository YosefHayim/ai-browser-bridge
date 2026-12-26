import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { createConnection, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getSocketLocation } from "@/background-chrome/socket-location.ts";

// A Windows pipe name with the 32-character part made from the socket key.
const pipePattern = /^\\\\\.\\pipe\\ai-browser-bridge-[0-9a-f]{32}$/;

describe("getSocketLocation", () => {
  let home: string;

  beforeEach(async () => {
    // A short folder name: macOS limits a socket path to 104 characters.
    home = await mkdtemp(join(tmpdir(), "bh-"));
  });

  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });

  it("uses a socket file in the bridge folder on macOS and Linux", async () => {
    const socketLocation = await getSocketLocation("darwin", home);

    expect(socketLocation.socketPath).toBe(
      join(home, ".ai-browser-bridge", "chrome-hold.sock"),
    );
    expect(socketLocation.socketKey).toHaveLength(32);
  });

  it("uses a named pipe on Windows and keeps the same name and key", async () => {
    const firstLocation = await getSocketLocation("win32", home);
    const secondLocation = await getSocketLocation("win32", home);

    expect(firstLocation.socketPath).toMatch(pipePattern);
    expect(secondLocation.socketPath).toBe(firstLocation.socketPath);
    expect(secondLocation.socketKey.equals(firstLocation.socketKey)).toBe(true);
  });

  it("gives every command that starts at once the same key", async () => {
    const startingCommands = Array.from({ length: 20 }, () =>
      getSocketLocation("win32", home),
    );
    const socketLocations = await Promise.all(startingCommands);
    const firstPath = socketLocations[0]?.socketPath;
    const bridgeFiles = await readdir(join(home, ".ai-browser-bridge"));

    for (const socketLocation of socketLocations) {
      expect(socketLocation.socketPath).toBe(firstPath);
    }

    expect(bridgeFiles).toEqual(["hold-key"]);
  });

  it.skipIf(process.platform == "win32")(
    "keeps the socket key readable by this user only",
    async () => {
      await getSocketLocation(process.platform, home);

      const bridgeFolder = await stat(join(home, ".ai-browser-bridge"));
      const keyFile = await stat(join(home, ".ai-browser-bridge", "hold-key"));

      expect(bridgeFolder.mode & 0o777).toBe(0o700);
      expect(keyFile.mode & 0o777).toBe(0o600);
    },
  );

  it("refuses a damaged socket key", async () => {
    await getSocketLocation("win32", home);
    await writeFile(join(home, ".ai-browser-bridge", "hold-key"), "short");

    await expect(getSocketLocation("win32", home)).rejects.toThrow(
      "is damaged",
    );
  });

  it("gives an address a server can listen on for this system", async () => {
    const { socketPath } = await getSocketLocation(process.platform, home);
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
