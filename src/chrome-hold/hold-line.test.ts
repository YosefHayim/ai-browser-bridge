import { mkdtemp, rm } from "node:fs/promises";
import { connect, createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { getHoldLine, sendHoldAnswer } from "./hold-line.ts";

const smallLimits = {
  lineName: "request",
  largestLineCharacters: 16,
  lineWaitMilliseconds: 50,
};

let testFolder: string | null = null;
let server: Server | null = null;
let caller: Socket | null = null;

afterEach(async () => {
  caller?.destroy();
  server?.close();

  if (testFolder != null) {
    await rm(testFolder, { recursive: true, force: true });
  }

  caller = null;
  server = null;
  testFolder = null;
});

// Starts a hold-like server and a caller that never closes its own side.
async function openHeldSocketPair(): Promise<{
  heldSocket: Socket;
  openCaller: Socket;
}> {
  testFolder = await mkdtemp(join(tmpdir(), "bridge-hold-"));
  const socketPath = join(testFolder, "hold.sock");
  const listeningServer = createServer();
  server = listeningServer;

  await new Promise<void>((resolve) => {
    listeningServer.listen(socketPath, resolve);
  });

  const accepting = new Promise<Socket>((resolve) => {
    listeningServer.once("connection", resolve);
  });
  const openCaller = connect({ path: socketPath, allowHalfOpen: true });
  caller = openCaller;

  await new Promise<void>((resolve) => {
    openCaller.once("connect", resolve);
  });

  return { heldSocket: await accepting, openCaller };
}

function waitForClose(socket: Socket): Promise<void> {
  return new Promise((resolve) => {
    socket.once("close", () => resolve());
  });
}

describe("getHoldLine", () => {
  test("reads the first line a command sends", async () => {
    const { heldSocket, openCaller } = await openHeldSocketPair();

    openCaller.write('{"kind":"ping"}\n');

    await expect(getHoldLine(heldSocket, smallLimits)).resolves.toBe(
      '{"kind":"ping"}',
    );
  });

  test("refuses a request longer than the limit", async () => {
    const { heldSocket, openCaller } = await openHeldSocketPair();

    openCaller.write("x".repeat(40));

    await expect(getHoldLine(heldSocket, smallLimits)).rejects.toThrow(
      "The Chrome hold request is too long.",
    );
  });

  test("refuses a socket that closes before its line ends", async () => {
    const { heldSocket, openCaller } = await openHeldSocketPair();

    openCaller.end("half a line");

    await expect(getHoldLine(heldSocket, smallLimits)).rejects.toThrow(
      "The Chrome hold socket closed before the request arrived.",
    );
  });

  test("gives up on a command that sends nothing", async () => {
    const { heldSocket } = await openHeldSocketPair();

    await expect(getHoldLine(heldSocket, smallLimits)).rejects.toThrow(
      "Waited too long for the Chrome hold request.",
    );
  });
});

describe("sendHoldAnswer", () => {
  test("sends the answer and closes the socket while the caller stays open", async () => {
    const { heldSocket, openCaller } = await openHeldSocketPair();
    const receivedChunks: string[] = [];

    openCaller.setEncoding("utf8");
    openCaller.on("data", (chunk: string) => {
      receivedChunks.push(chunk);
    });

    const heldSocketClosing = waitForClose(heldSocket);
    const answerArriving = new Promise<void>((resolve) => {
      openCaller.once("end", () => resolve());
    });

    sendHoldAnswer(heldSocket, {
      error: "The Chrome hold request is too long.",
    });
    await heldSocketClosing;
    await answerArriving;

    expect(heldSocket.destroyed).toBe(true);
    expect(receivedChunks.join("")).toBe(
      '{"error":"The Chrome hold request is too long."}\n',
    );
  });

  test("closes a silent caller after the wait runs out", async () => {
    const { heldSocket } = await openHeldSocketPair();
    const heldSocketClosing = waitForClose(heldSocket);

    await getHoldLine(heldSocket, smallLimits).catch((error: unknown) => {
      sendHoldAnswer(heldSocket, { error: String(error) });
    });
    await heldSocketClosing;

    expect(heldSocket.destroyed).toBe(true);
  });
});
