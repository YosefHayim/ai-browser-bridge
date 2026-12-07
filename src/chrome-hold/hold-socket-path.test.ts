import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createConnection, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getChromeHoldSocketPath } from "@/chrome-hold/hold-socket-path.ts";

// A Windows pipe name with the 32-character random part this module writes.
const holdPipePattern = /^\\\\\.\\pipe\\ai-browser-bridge-[0-9a-f]{32}$/;

describe("getChromeHoldSocketPath", () => {
  let home: string;

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "bridge-hold-path-"));
  });

  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });

  it("uses a socket file in the bridge folder on macOS and Linux", async () => {
    const socketPath = await getChromeHoldSocketPath("darwin", home);

    expect(socketPath).toBe(join(home, ".ai-browser-bridge", "chrome.sock"));
  });

  it("uses a random named pipe on Windows and keeps the same name", async () => {
    const firstPath = await getChromeHoldSocketPath("win32", home);
    const secondPath = await getChromeHoldSocketPath("win32", home);

    expect(firstPath).toMatch(holdPipePattern);
    expect(secondPath).toBe(firstPath);
  });

  it("refuses a damaged saved pipe name", async () => {
    const bridgeFolder = join(home, ".ai-browser-bridge");

    await getChromeHoldSocketPath("win32", home);
    await writeFile(join(bridgeFolder, "hold-pipe-name"), "../other-pipe");

    await expect(getChromeHoldSocketPath("win32", home)).rejects.toThrow(
      "is damaged",
    );
  });

  it("gives an address a server can listen on for this system", async () => {
    const socketPath = await getChromeHoldSocketPath(process.platform, home);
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
