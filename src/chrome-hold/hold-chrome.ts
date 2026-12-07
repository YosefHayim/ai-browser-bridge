// Holds the bridge Chrome connection after the first command.
// Later commands talk to this process over a local socket.

import { chmod, rm } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { ReplyListener } from "@/chat/reply-listener.ts";
import {
  ChromeHold,
  openCheckedHoldSocket,
  parseHoldCall,
} from "@/chrome-hold/chrome-hold.ts";
import { getHoldLine, sendHoldAnswer } from "@/chrome-hold/hold-line.ts";
import { getChromeHoldLocation } from "@/chrome-hold/hold-location.ts";
import { sendHoldProof } from "@/chrome-hold/hold-proof.ts";

// An ask with its prompt and file paths fits well inside this.
const largestRequestCharacters = 4 * 1024 * 1024;
// A command writes its request as soon as it connects.
const requestWaitMilliseconds = 30_000;
const ownerOnlySocketMode = 0o600;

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

const holdLocation = await getChromeHoldLocation();
const socketPath = holdLocation.socketPath;
const isNamedPipe = process.platform == "win32";
// Throws when a listener at this address cannot prove it holds the key, so
// this hold stops with that error instead of quietly leaving it in place.
const existingHold = await openCheckedHoldSocket(holdLocation);

if (existingHold != null) {
  existingHold.end();
  process.exit(0);
}

// A socket file left by a hold that crashed blocks listen. Windows removes a
// named pipe when its process ends, so there is nothing to clean up there.
if (!isNamedPipe) await rm(socketPath, { force: true });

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

// The private folder is what keeps other users out; the socket mode backs it
// up. A Windows named pipe has no file mode. Its default access lets only this
// user, administrators, and the system connect to it to send requests.
if (!isNamedPipe) await chmod(socketPath, ownerOnlySocketMode);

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

  let answer: unknown;

  try {
    await sendHoldProof(socket, holdLocation.holdKey);

    const requestLine = await getHoldLine(socket, {
      lineName: "request",
      largestLineCharacters: largestRequestCharacters,
      lineWaitMilliseconds: requestWaitMilliseconds,
    });
    const request = parseHoldCall(requestLine);
    const forwarder = new HoldReplyForwarder(socket);
    const reply = await hold.runHoldCall(request, forwarder, pause.signal);
    let storedReply = reply;

    if (reply == null) storedReply = null;

    answer = { result: storedReply };

    // Ask and retry send a whole reply, which the command reads as it is.
    const isChatReply = request.kind == "ask" || request.kind == "retry";

    if (isChatReply) answer = reply;
  } catch (error) {
    let message = String(error);

    if (error instanceof Error) message = error.message;

    answer = { error: message };
  }

  sendHoldAnswer(socket, answer);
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
