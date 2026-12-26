// Holds the bridge Chrome connection after the first command.
// Later commands talk to this process over a local socket.

import { once } from "node:events";
import { chmod, rm } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { pickTaskError } from "@/chat/dot-task.ts";
import { ReplyListener } from "@/chat/reply-listener.ts";
import {
  ChromeHold,
  openCheckedHoldSocket,
  parseHoldCall,
} from "@/chrome-hold/chrome-hold.ts";
import { getHoldLine, sendHoldAnswer } from "@/chrome-hold/hold-line.ts";
import { getChromeHoldLocation } from "@/chrome-hold/hold-location.ts";
import { sendHoldProof } from "@/chrome-hold/hold-proof.ts";
import {
  getInstalledPackageVersion,
  isHoldOutdated,
} from "@/chrome-hold/hold-version.ts";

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

const hold = new ChromeHold();
const startedVersion = await getInstalledPackageVersion();
hold.dotQueue.onIdle(leaveWhenRetiredAndIdle);
let activeCallCount = 0;
let isRetiring = false;
const server = createServer(acceptHeldAsk);

try {
  await listen(server, socketPath);
} catch (error) {
  if (!isAddressTaken(error)) {
    throw error;
  }

  await listenOverCrashedHold();
}

// The private folder is what keeps other users out; the socket mode backs it
// up. A Windows named pipe has no file mode. Its default access lets only this
// user, administrators, and the system connect to it to send requests.
if (!isNamedPipe) {
  await chmod(socketPath, ownerOnlySocketMode);
}

// A task that was working when the last hold stopped is watched again. Nothing
// new is sent until a command adds a task, resumes the queue, or waits.
void hold.dotQueue.resumeWatching().catch(function reportWatchingFailure(
  error: unknown,
) {
  // The hold keeps running. The reason is printed, never a prompt or an answer.
  console.error(
    `Dot queue: could not watch the working task: ${pickTaskError(error)}`,
  );
});

function acceptHeldAsk(socket: Socket): void {
  activeCallCount += 1;
  void answerHeldAsk(socket).finally(finishCall);
}

function finishCall(): void {
  activeCallCount -= 1;
  leaveWhenRetiredAndIdle();
}

// The Dot queue is not a socket call, but it is work too: a hold that sends a
// task to Dot never leaves in the middle of it.
function leaveWhenRetiredAndIdle(): void {
  const isQueueBusy = hold.dotQueue.isBusy();
  const isRetiredAndIdle =
    isRetiring && activeCallCount == 0 && isQueueBusy == false;

  if (isRetiredAndIdle) {
    process.exit(0);
  }
}

// After an upgrade this hold would keep running old code. It stops taking new
// connections, frees its socket for the new hold, and leaves when its calls end.
async function retireHold(): Promise<void> {
  // A second outdated call must not remove the socket the new hold now listens on.
  if (isRetiring) {
    return;
  }

  isRetiring = true;
  server.close();
  // A newer hold takes over the queue, so the lock is freed here.
  await hold.dotQueue.retire();

  if (!isNamedPipe) {
    await rm(socketPath, { force: true });
  }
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
    const installedVersion = await getInstalledPackageVersion();

    // A hold that sends or watches a Dot task keeps running its old code until
    // the task ends, so the task is not cut off.
    const mustRetire =
      isHoldOutdated(startedVersion, installedVersion) &&
      hold.dotQueue.isBusy() == false;

    if (mustRetire) {
      await retireHold();
      sendHoldAnswer(socket, { holdOutdated: true });

      // Leaving before the socket closes could drop the answer.
      if (!socket.destroyed) {
        await once(socket, "close");
      }

      return;
    }

    const request = parseHoldCall(requestLine);
    const forwarder = new HoldReplyForwarder(socket);
    const reply = await hold.runHoldCall(request, forwarder, pause.signal);
    let storedReply = reply;

    if (reply == null) {
      storedReply = null;
    }

    answer = { result: storedReply };

    // Ask and retry send a whole reply, which the command reads as it is.
    const isChatReply = request.kind == "ask" || request.kind == "retry";

    if (isChatReply) {
      answer = reply;
    }
  } catch (error) {
    let message = String(error);

    if (error instanceof Error) {
      message = error.message;
    }

    answer = { error: message };
  }

  sendHoldAnswer(socket, answer);
}

// The address is taken. Several holds can start at once after an upgrade, so
// a socket file is removed only when no hold answers on it: a hold that
// crashed left it behind. Windows removes a named pipe when its process ends.
async function listenOverCrashedHold(): Promise<void> {
  const runningHold = await openCheckedHoldSocket(holdLocation);

  if (runningHold != null) {
    runningHold.end();
    process.exit(0);
  }

  if (isNamedPipe) {
    process.exit(0);
  }

  await rm(socketPath, { force: true });

  try {
    await listen(server, socketPath);
  } catch (error) {
    if (isAddressTaken(error)) {
      process.exit(0);
    }

    throw error;
  }
}

function isAddressTaken(error: unknown): boolean {
  return (
    error instanceof Error && "code" in error && error.code == "EADDRINUSE"
  );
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
