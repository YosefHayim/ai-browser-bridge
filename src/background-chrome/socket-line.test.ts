import { mkdtemp, rm } from "node:fs/promises";
import { connect, createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  readSocketLine,
  sendSocketAnswer,
} from "@/background-chrome/socket-line.ts";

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

// Starts a background process-like server and a caller that never closes its
// own side.
async function openSocketPair(): Promise<{
  processSocket: Socket;
  openCaller: Socket;
}> {
  testFolder = await mkdtemp(join(tmpdir(), "socket-line-"));
  const socketPath = join(testFolder, "chrome.sock");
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

  return { processSocket: await accepting, openCaller };
}

function waitForClose(socket: Socket): Promise<void> {
  return new Promise((resolve) => {
    socket.once("close", () => resolve());
  });
}

describe("readSocketLine", () => {
  test("reads the first line a command sends", async () => {
    const { processSocket, openCaller } = await openSocketPair();

    openCaller.write('{"kind":"ping"}\n');

    await expect(readSocketLine(processSocket, smallLimits)).resolves.toBe(
      '{"kind":"ping"}',
    );
  });

  test("refuses a request longer than the limit", async () => {
    const { processSocket, openCaller } = await openSocketPair();

    openCaller.write("x".repeat(40));

    await expect(readSocketLine(processSocket, smallLimits)).rejects.toThrow(
      "The background Chrome process request is too long.",
    );
  });

  test("refuses a socket that closes before its line ends", async () => {
    const { processSocket, openCaller } = await openSocketPair();

    openCaller.end("half a line");

    await expect(readSocketLine(processSocket, smallLimits)).rejects.toThrow(
      "The background Chrome process socket closed before the request arrived.",
    );
  });

  test("gives up on a command that sends nothing", async () => {
    const { processSocket } = await openSocketPair();

    await expect(readSocketLine(processSocket, smallLimits)).rejects.toThrow(
      "Waited too long for the background Chrome process request.",
    );
  });
});

describe("sendSocketAnswer", () => {
  test("sends the answer and closes the socket while the caller stays open", async () => {
    const { processSocket, openCaller } = await openSocketPair();
    const receivedChunks: string[] = [];

    openCaller.setEncoding("utf8");
    openCaller.on("data", (chunk: string) => {
      receivedChunks.push(chunk);
    });

    const processSocketClosing = waitForClose(processSocket);
    const answerArriving = new Promise<void>((resolve) => {
      openCaller.once("end", () => resolve());
    });

    sendSocketAnswer(processSocket, {
      error: "The background Chrome process request is too long.",
    });
    await processSocketClosing;
    await answerArriving;

    expect(processSocket.destroyed).toBe(true);
    expect(receivedChunks.join("")).toBe(
      '{"error":"The background Chrome process request is too long."}\n',
    );
  });

  test("closes a silent caller after the wait runs out", async () => {
    const { processSocket } = await openSocketPair();
    const processSocketClosing = waitForClose(processSocket);

    await readSocketLine(processSocket, smallLimits).catch((error: unknown) => {
      sendSocketAnswer(processSocket, { error: String(error) });
    });
    await processSocketClosing;

    expect(processSocket.destroyed).toBe(true);
  });
});
