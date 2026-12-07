// Holds the bridge Chrome connection after the first command.
// Later commands talk to this process over a local socket.

import { mkdir, rm } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { dirname } from "node:path";
import { ReplyListener } from "@/chat/reply-listener.ts";
import {
  ChromeHold,
  getChromeHoldSocketPath,
  openHoldSocket,
  parseHoldCall,
} from "@/chrome-hold/chrome-hold.ts";

class HoldReplyForwarder extends ReplyListener {
  private readonly socket: Socket;

  constructor(socket: Socket) {
    super();
    this.socket = socket;
  }

  override async receive(reply: string): Promise<void> {
    this.socket.write(`${JSON.stringify({ progress: reply })}\n`);
  }
}

const socketPath = getChromeHoldSocketPath();
const existingHold = await openHoldSocket(socketPath);

if (existingHold != null) {
  existingHold.end();
  process.exit(0);
}

await mkdir(dirname(socketPath), { recursive: true });
await rm(socketPath, { force: true });

const hold = new ChromeHold();
const server = createServer(acceptHeldAsk);

try {
  await listen(server, socketPath);
} catch (error) {
  const isAlreadyHeld =
    error instanceof Error && "code" in error && error.code == "EADDRINUSE";

  if (isAlreadyHeld) process.exit(0);

  throw error;
}

function acceptHeldAsk(socket: Socket): void {
  void answerHeldAsk(socket);
}

async function answerHeldAsk(socket: Socket): Promise<void> {
  // A command that quits closes its socket. That pauses work that can stop between steps.
  const pause = new AbortController();

  socket.once("close", stopCall);
  socket.on("error", stopCall);

  function stopCall(): void {
    pause.abort();
  }

  try {
    const request = parseHoldCall(await getRequestLine(socket));
    const forwarder = new HoldReplyForwarder(socket);
    const reply = await hold.runHoldCall(request, forwarder, pause.signal);
    let storedReply = reply;

    if (reply == null) storedReply = null;

    let message: unknown = { result: storedReply };

    if (request.kind == "ask") message = reply;

    socket.write(`${JSON.stringify(message)}\n`);
  } catch (error) {
    let message = String(error);

    if (error instanceof Error) message = error.message;

    socket.write(`${JSON.stringify({ error: message })}\n`);
  } finally {
    socket.end();
  }
}

function getRequestLine(socket: Socket): Promise<string> {
  let received = "";

  socket.setEncoding("utf8");

  return new Promise((resolve, reject) => {
    socket.on("data", receiveRequestChunk);
    socket.once("end", reportClosed);
    socket.once("error", reject);

    function receiveRequestChunk(chunk: string): void {
      received += chunk;

      const newline = received.indexOf("\n");

      if (newline < 0) return;

      socket.off("data", receiveRequestChunk);
      socket.off("end", reportClosed);
      resolve(received.slice(0, newline));
    }

    function reportClosed(): void {
      reject(new Error("Chrome hold received a closed ask."));
    }
  });
}

function listen(server: Server, path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(path, () => {
      server.off("error", reject);
      resolve();
    });
  });
}
