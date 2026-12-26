// The background process itself: it keeps Chrome connected after the first
// command, and later commands talk to it over a local socket.
// It is built as hold-chrome.mjs, the name older versions start it by.

import { once } from "node:events";
import { chmod, rm } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { BackgroundChrome } from "@/background-chrome/connections.ts";
import {
  getInstalledPackageVersion,
  isProcessOutdated,
} from "@/background-chrome/installed-version.ts";
import { sendKeyProof } from "@/background-chrome/key-proof.ts";
import {
  openCheckedSocket,
  openSocketAt,
} from "@/background-chrome/open-socket.ts";
import { parseBackgroundChromeCall } from "@/background-chrome/parse-call.ts";
import {
  readSocketLine,
  sendSocketAnswer,
} from "@/background-chrome/socket-line.ts";
import { getSocketLocation } from "@/background-chrome/socket-location.ts";
import { describeTaskError } from "@/chat/dot/turn-end.ts";
import { ReplyListener } from "@/chat/reply-listener.ts";

// An ask with its prompt and file paths fits well inside this.
const largestRequestCharacters = 4 * 1024 * 1024;
// A command writes its request as soon as it connects.
const requestWaitMilliseconds = 30_000;
const ownerOnlySocketMode = 0o600;

class ReplyForwarder extends ReplyListener {
  private readonly socket: Socket;

  constructor(socket: Socket) {
    super();
    this.socket = socket;
  }

  override async receive(reply: string): Promise<void> {
    this.socket.write(`${JSON.stringify({ progress: reply })}\n`);
  }
}

const socketLocation = await getSocketLocation();
const socketPath = socketLocation.socketPath;
const isNamedPipe = process.platform == "win32";
// Throws when a listener at this address cannot prove it holds the key, so this
// background process stops with that error instead of quietly leaving it in
// place.
const existingProcess = await openCheckedSocket(socketLocation);

if (existingProcess != null) {
  existingProcess.end();
  process.exit(0);
}

const backgroundChrome = new BackgroundChrome();
const startedVersion = await getInstalledPackageVersion();
backgroundChrome.dotQueue.onIdle(leaveWhenRetiredAndIdle);
let activeCallCount = 0;
let isRetiring = false;
const server = createServer(acceptCall);

try {
  await listen(server, socketPath);
} catch (error) {
  if (!isAddressTaken(error)) {
    throw error;
  }

  await listenOverCrashedProcess();
}

// The private folder is what keeps other users out; the socket mode backs it
// up. A Windows named pipe has no file mode. Its default access lets only this
// user, administrators, and the system connect to it to send requests.
if (!isNamedPipe) {
  await chmod(socketPath, ownerOnlySocketMode);
}

// A task that was working when the last background process stopped is watched
// again. Nothing new is sent until a command adds a task, resumes the queue, or
// waits.
void backgroundChrome.dotQueue
  .resumeWatching()
  .catch(function reportWatchingFailure(error: unknown) {
    // The background process keeps running. The reason is printed, never a prompt
    // or an answer.
    console.error(
      `Dot queue: could not watch the working task: ${describeTaskError(error)}`,
    );
  });

function acceptCall(socket: Socket): void {
  activeCallCount += 1;
  void answerCall(socket).finally(finishCall);
}

function finishCall(): void {
  activeCallCount -= 1;
  leaveWhenRetiredAndIdle();
}

// The Dot queue is not a socket call, but it is work too: a background process
// that sends a task to Dot never leaves in the middle of it.
function leaveWhenRetiredAndIdle(): void {
  const isQueueBusy = backgroundChrome.dotQueue.isBusy();
  const isRetiredAndIdle =
    isRetiring && activeCallCount == 0 && isQueueBusy == false;

  if (isRetiredAndIdle) {
    process.exit(0);
  }
}

// After an upgrade this background process would keep running old code. It
// stops taking new connections, frees its socket for the new background
// process, and leaves when its calls end.
async function retireProcess(): Promise<void> {
  // A second outdated call must not remove the socket the new background
  // process now listens on.
  if (isRetiring) {
    return;
  }

  isRetiring = true;
  server.close();
  // A newer background process takes over the queue, so the lock is freed here.
  await backgroundChrome.dotQueue.retire();

  if (!isNamedPipe) {
    await rm(socketPath, { force: true });
  }
}

async function answerCall(socket: Socket): Promise<void> {
  // A command that quits closes its socket. That pauses work that can stop between steps.
  const pause = new AbortController();

  socket.once("close", stopCall);
  socket.on("error", stopCall);

  function stopCall(): void {
    pause.abort();
  }

  let answer: unknown;

  try {
    await sendKeyProof(socket, socketLocation.socketKey);

    const requestLine = await readSocketLine(socket, {
      lineName: "request",
      largestLineCharacters: largestRequestCharacters,
      lineWaitMilliseconds: requestWaitMilliseconds,
    });
    const installedVersion = await getInstalledPackageVersion();

    // A background process that sends or watches a Dot task keeps running its
    // old code until the task ends, so the task is not cut off.
    const mustRetire =
      isProcessOutdated(startedVersion, installedVersion) &&
      backgroundChrome.dotQueue.isBusy() == false;

    if (mustRetire) {
      await retireProcess();
      // Commands of older versions read this field, so it keeps its name.
      sendSocketAnswer(socket, { holdOutdated: true });

      // Leaving before the socket closes could drop the answer.
      if (!socket.destroyed) {
        await once(socket, "close");
      }

      return;
    }

    const request = parseBackgroundChromeCall(requestLine);
    const forwarder = new ReplyForwarder(socket);
    const reply = await backgroundChrome.runCall(
      request,
      forwarder,
      pause.signal,
    );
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

  sendSocketAnswer(socket, answer);
}

// The address is taken. Several background processes can start at once after an
// upgrade, so a socket file is removed only when no background process answers
// on it: a background process that crashed left it behind. Windows removes a
// named pipe when its process ends.
async function listenOverCrashedProcess(): Promise<void> {
  const runningProcess = await openCheckedSocket(socketLocation);

  if (runningProcess != null) {
    runningProcess.end();
    process.exit(0);
  }

  if (isNamedPipe) {
    process.exit(0);
  }

  // A process that still takes connections is alive, even when it hangs up at
  // once, so its socket file stays.
  const liveSocket = await openSocketAt(socketPath);

  if (liveSocket != null) {
    liveSocket.destroy();
    throw new Error(
      "A background Chrome process is running, but it hangs up on every command.",
    );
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
