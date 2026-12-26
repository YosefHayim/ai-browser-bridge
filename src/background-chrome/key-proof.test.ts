import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import {
  createConnection,
  createServer,
  type Server,
  type Socket,
} from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkKeyProof,
  getKeyProof,
  sendKeyProof,
} from "@/background-chrome/key-proof.ts";
import { openCheckedSocket } from "@/background-chrome/open-socket.ts";
import { readSocketLine } from "@/background-chrome/socket-line.ts";
import {
  getSocketLocation,
  type SocketLocation,
} from "@/background-chrome/socket-location.ts";

// One challenge line: 64 lower-case hex characters and a newline.
const challengeLinePattern = /^[0-9a-f]{64}\n$/;
const proofMismatchMessage = "cannot prove it is your bridge";

let home: string;
let socketLocation: SocketLocation;
let server: Server | null = null;

beforeEach(async () => {
  // A short folder name: macOS limits a socket path to 104 characters.
  home = await mkdtemp(join(tmpdir(), "bh-"));
  // The current system's real address, so Windows runs this on a named pipe.
  socketLocation = await getSocketLocation(process.platform, home);
});

afterEach(async () => {
  const openServer = server;

  server = null;

  if (openServer != null) {
    await new Promise((resolve) => openServer.close(resolve));
  }

  await rm(home, { recursive: true, force: true });
});

async function startListener(
  acceptSocket: (socket: Socket) => void,
): Promise<void> {
  const listeningServer = createServer(acceptSocket);

  server = listeningServer;

  await new Promise<void>((resolve, reject) => {
    listeningServer.once("error", reject);
    listeningServer.listen(socketLocation.socketPath, () => resolve());
  });
}

describe("background Chrome proof", () => {
  it("stays the proof that version 0.14.4 gives, so an upgrade can replace its process", () => {
    const socketKey = Buffer.alloc(32, 7);
    const challenge = "ab".repeat(32);

    expect(getKeyProof(socketKey, challenge)).toBe(
      "89815655b63724f2ad0d7df9f06ce92390a550e75b23f0036313c1d1f3a5adbf",
    );
  });

  it("lets a command send its call to the real background process", async () => {
    const receivingCall = new Promise<string>((resolve, reject) => {
      void startListener(async (socket) => {
        try {
          await sendKeyProof(socket, socketLocation.socketKey);
          resolve(
            await readSocketLine(socket, {
              lineName: "request",
              largestLineCharacters: 100,
              lineWaitMilliseconds: 5_000,
            }),
          );
          socket.end();
        } catch (error) {
          reject(error);
        }
      });
    });

    await waitForListener();

    const socket = await openCheckedSocket(socketLocation);

    expect(socket).toBeDefined();
    socket?.write('{"kind":"ping"}\n');

    await expect(receivingCall).resolves.toBe('{"kind":"ping"}');
    socket?.destroy();
  });

  // After an update the old process stops listening while commands connect to it.
  it("counts a process that hangs up before its proof as not listening", async () => {
    await startListener((socket) => {
      socket.destroy();
    });

    await expect(openCheckedSocket(socketLocation)).resolves.toBeUndefined();
  });

  it("counts a process that leaves after the challenge as not listening", async () => {
    await startListener((socket) => {
      socket.once("data", () => socket.destroy());
    });

    await expect(openCheckedSocket(socketLocation)).resolves.toBeUndefined();
  });

  it("sends nothing but the challenge to a listener without the key", async () => {
    const otherKey = randomBytes(32);
    let receivedByListener = "";

    await startListener(async (socket) => {
      socket.on("data", (chunk: Buffer) => {
        receivedByListener += chunk.toString("utf8");
      });
      await sendKeyProof(socket, otherKey).catch(() => socket.destroy());
    });

    await expect(openCheckedSocket(socketLocation)).rejects.toThrow(
      proofMismatchMessage,
    );
    expect(receivedByListener).toMatch(challengeLinePattern);
  });

  it("refuses an older background process that answers without a proof", async () => {
    await startListener((socket) => {
      // An older background process read its socket, so it saw the command
      // close.
      socket.resume();
      socket.end(
        '{"error":"Background Chrome process received an ask it could not read."}\n',
      );
    });

    await expect(openCheckedSocket(socketLocation)).rejects.toThrow(
      proofMismatchMessage,
    );
  });

  it("returns undefined when nothing listens yet", async () => {
    await expect(openCheckedSocket(socketLocation)).resolves.toBeUndefined();
  });

  it("makes the background process refuse a challenge it cannot read", async () => {
    const answeringChallenge = new Promise<void>((resolve, reject) => {
      void startListener((socket) => {
        sendKeyProof(socket, socketLocation.socketKey).then(resolve, reject);
      });
    });

    await waitForListener();

    const socket = await connectTo(socketLocation.socketPath);

    socket.write("not a challenge\n");

    await expect(answeringChallenge).rejects.toThrow(
      "Background Chrome process received a challenge it could not read.",
    );
    socket.destroy();
  });

  it("checks the proof on a socket the test opened itself", async () => {
    await startListener((socket) => {
      void sendKeyProof(socket, socketLocation.socketKey);
    });

    const socket = await connectTo(socketLocation.socketPath);

    await expect(
      checkKeyProof(socket, socketLocation.socketKey),
    ).resolves.toBeUndefined();
    socket.destroy();
  });
});

// startListener runs inside a promise in two tests, so wait for it to listen.
async function waitForListener(): Promise<void> {
  while (server == null || !server.listening) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function connectTo(socketPath: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(socketPath, () => resolve(socket));

    socket.once("error", reject);
  });
}
