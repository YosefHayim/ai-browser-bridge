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
import { openCheckedHoldSocket } from "@/chrome-hold/chrome-hold.ts";
import { getHoldLine } from "@/chrome-hold/hold-line.ts";
import {
  type ChromeHoldLocation,
  getChromeHoldLocation,
} from "@/chrome-hold/hold-location.ts";
import { checkHoldProof, sendHoldProof } from "@/chrome-hold/hold-proof.ts";

// One challenge line: 64 lower-case hex characters and a newline.
const challengeLinePattern = /^[0-9a-f]{64}\n$/;
const proofMismatchMessage = "cannot prove it is your bridge hold";

let home: string;
let holdLocation: ChromeHoldLocation;
let server: Server | null = null;

beforeEach(async () => {
  // A short folder name: macOS limits a socket path to 104 characters.
  home = await mkdtemp(join(tmpdir(), "bh-"));
  // The current system's real address, so Windows runs this on a named pipe.
  holdLocation = await getChromeHoldLocation(process.platform, home);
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
    listeningServer.listen(holdLocation.socketPath, () => resolve());
  });
}

describe("hold proof", () => {
  it("lets a command send its call to the real hold", async () => {
    const receivingCall = new Promise<string>((resolve, reject) => {
      void startListener(async (socket) => {
        try {
          await sendHoldProof(socket, holdLocation.holdKey);
          resolve(
            await getHoldLine(socket, {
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

    const socket = await openCheckedHoldSocket(holdLocation);

    expect(socket).toBeDefined();
    socket?.write('{"kind":"ping"}\n');

    await expect(receivingCall).resolves.toBe('{"kind":"ping"}');
    socket?.destroy();
  });

  it("sends nothing but the challenge to a listener without the key", async () => {
    const otherKey = randomBytes(32);
    let receivedByListener = "";

    await startListener(async (socket) => {
      socket.on("data", (chunk: Buffer) => {
        receivedByListener += chunk.toString("utf8");
      });
      await sendHoldProof(socket, otherKey).catch(() => socket.destroy());
    });

    await expect(openCheckedHoldSocket(holdLocation)).rejects.toThrow(
      proofMismatchMessage,
    );
    expect(receivedByListener).toMatch(challengeLinePattern);
  });

  it("refuses an older hold that answers without a proof", async () => {
    await startListener((socket) => {
      // An older hold read its socket, so it saw the command close.
      socket.resume();
      socket.end(
        '{"error":"Chrome hold received an ask it could not read."}\n',
      );
    });

    await expect(openCheckedHoldSocket(holdLocation)).rejects.toThrow(
      proofMismatchMessage,
    );
  });

  it("returns undefined when nothing listens yet", async () => {
    await expect(openCheckedHoldSocket(holdLocation)).resolves.toBeUndefined();
  });

  it("makes the hold refuse a challenge it cannot read", async () => {
    const answeringChallenge = new Promise<void>((resolve, reject) => {
      void startListener((socket) => {
        sendHoldProof(socket, holdLocation.holdKey).then(resolve, reject);
      });
    });

    await waitForListener();

    const socket = await connectTo(holdLocation.socketPath);

    socket.write("not a challenge\n");

    await expect(answeringChallenge).rejects.toThrow(
      "Chrome hold received a challenge it could not read.",
    );
    socket.destroy();
  });

  it("checks the proof on a socket the test opened itself", async () => {
    await startListener((socket) => {
      void sendHoldProof(socket, holdLocation.holdKey);
    });

    const socket = await connectTo(holdLocation.socketPath);

    await expect(
      checkHoldProof(socket, holdLocation.holdKey),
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
