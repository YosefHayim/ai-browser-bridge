// Sends a command's call to the background Chrome process, starts that process
// when none is running, and reads the answer.

import type { Socket } from "node:net";
import type {
  AskRequest,
  BackgroundChromeAnswer,
  BackgroundChromeRequest,
  ChromeAddress,
  ReplyStatusRequest,
  RetryRequest,
} from "@/background-chrome/call.ts";
import type { DotQueueAction } from "@/background-chrome/dot/call.ts";
import { processOutdatedMessage } from "@/background-chrome/installed-version.ts";
import { openCheckedSocket } from "@/background-chrome/open-socket.ts";
import {
  requireFields,
  requireString,
} from "@/background-chrome/read-fields.ts";
import { getSocketLocation } from "@/background-chrome/socket-location.ts";
import {
  startBackgroundChrome,
  waitForBackgroundChrome,
} from "@/background-chrome/start-process.ts";
import {
  isBridgeChromeShown,
  openBridgeChrome,
} from "@/browser/bridge-chrome.ts";
import type { ChatReply } from "@/chat/ask-chatgpt.ts";
import {
  type DetachedAsk,
  parseDetachedAsk,
} from "@/chat/detached-ask-chatgpt.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  parseReplyStatus,
  type ReplyStatus,
} from "@/providers/chatgpt/reply-status.ts";

export interface AskAnswer {
  reply: ChatReply;
  startedProcess: boolean;
}

// An answer with generated pages or many files can be large, but never this large.
const largestAnswerCharacters = 16 * 1024 * 1024;

export async function askBackgroundChrome(
  request: AskRequest,
  listener?: ReplyListener,
  provider?: string,
): Promise<AskAnswer> {
  const address: ChromeAddress = {};

  if (request.limits.cdpUrl != null) {
    address.cdpUrl = request.limits.cdpUrl;
  }

  if (request.limits.debugPort != null) {
    address.debugPort = request.limits.debugPort;
  }

  const isProviderNamed = provider != null && provider.length > 0;

  if (isProviderNamed) {
    address.provider = provider;
  }

  const chromeAnswer = await callBackgroundChrome(
    { kind: "ask", address, ask: request },
    listener,
  );

  return {
    reply: parseChatReply(chromeAnswer.unparsedAnswer),
    startedProcess: chromeAnswer.startedProcess,
  };
}

export async function askBackgroundChromeDetached(
  request: AskRequest,
): Promise<DetachedAsk> {
  const address: ChromeAddress = { provider: "chatgpt" };

  if (request.limits.cdpUrl != null) {
    address.cdpUrl = request.limits.cdpUrl;
  }

  if (request.limits.debugPort != null) {
    address.debugPort = request.limits.debugPort;
  }

  const chromeAnswer = await callBackgroundChrome({
    kind: "ask",
    address,
    ask: request,
  });

  return parseDetachedAsk(chromeAnswer.unparsedAnswer);
}

export async function retryInBackgroundChrome(
  request: RetryRequest,
  listener?: ReplyListener,
): Promise<AskAnswer> {
  const chromeAnswer = await callBackgroundChrome(request, listener);

  return {
    reply: parseChatReply(chromeAnswer.unparsedAnswer),
    startedProcess: chromeAnswer.startedProcess,
  };
}

// The stop signal closes the socket, so a wait that ran out of time can end
// while the background process is still busy with an earlier call.
export async function getReplyStatusFromBackgroundChrome(
  request: ReplyStatusRequest,
  stopSignal: AbortSignal,
): Promise<ReplyStatus> {
  const chromeAnswer = await callBackgroundChrome(
    request,
    undefined,
    stopSignal,
  );

  return parseReplyStatus(chromeAnswer.unparsedAnswer);
}

// Dot queue calls are answered from memory, so the stop signal is all they need
// besides the action.
export async function callDotQueue(
  address: ChromeAddress,
  dotAction: DotQueueAction,
  stopSignal?: AbortSignal,
): Promise<unknown> {
  const chromeAnswer = await callBackgroundChrome(
    { kind: "dot", address, dot: dotAction },
    undefined,
    stopSignal,
  );

  return chromeAnswer.unparsedAnswer;
}

// The background process opens Chrome the way it was started itself, which is
// usually hidden. So a command with --show opens Chrome before it sends its call.
export async function openChromeIfShown(
  address: ChromeAddress,
  isShown: boolean = isBridgeChromeShown(),
  openChrome: () => Promise<string> = openBridgeChrome,
): Promise<void> {
  const isOwnChromeNamed = address.cdpUrl != null || address.debugPort != null;

  if (isShown == false || isOwnChromeNamed) {
    return;
  }

  await openChrome();
}

export async function callBackgroundChrome(
  request: BackgroundChromeRequest,
  listener?: ReplyListener,
  stopSignal?: AbortSignal,
): Promise<BackgroundChromeAnswer> {
  stopSignal?.throwIfAborted();
  await openChromeIfShown(request.address);

  const socketLocation = await getSocketLocation();
  let socket = await openCheckedSocket(socketLocation);
  let startedProcess = false;

  if (socket == null) {
    startBackgroundChrome();
    startedProcess = true;
    socket = await waitForBackgroundChrome(socketLocation);
  }

  let openSocket = socket;

  function closeStoppedSocket(): void {
    openSocket.destroy(
      new Error("Stopped waiting for the background Chrome process."),
    );
  }

  async function openNewProcessSocket(): Promise<Socket> {
    startBackgroundChrome();
    startedProcess = true;
    openSocket = await waitForBackgroundChrome(socketLocation);

    if (stopSignal?.aborted == true) {
      closeStoppedSocket();
    }

    return openSocket;
  }

  stopSignal?.addEventListener("abort", closeStoppedSocket, { once: true });

  if (stopSignal?.aborted == true) {
    closeStoppedSocket();
  }

  try {
    const unparsedAnswer = await sendCallToCurrentProcess(
      openSocket,
      request,
      listener,
      openNewProcessSocket,
    );

    return { startedProcess, unparsedAnswer };
  } finally {
    stopSignal?.removeEventListener("abort", closeStoppedSocket);
  }
}

// A process that finds a newer package on disk answers that it is out of date
// and runs nothing. The call goes once more, to a process started from the new
// files.
export async function sendCallToCurrentProcess(
  socket: Socket,
  call: unknown,
  listener: ReplyListener | undefined,
  openNewProcessSocket: () => Promise<Socket>,
): Promise<unknown> {
  try {
    return await sendCallOverSocket(socket, call, listener);
  } catch (error) {
    const isProcessOutdated =
      error instanceof Error && error.message == processOutdatedMessage;

    if (!isProcessOutdated) {
      throw error;
    }
  }

  const newProcessSocket = await openNewProcessSocket();

  return await sendCallOverSocket(newProcessSocket, call, listener);
}

export async function sendCallOverSocket(
  socket: Socket,
  call: unknown,
  listener?: ReplyListener,
): Promise<unknown> {
  socket.write(`${JSON.stringify(call)}\n`);

  return await readAnswer(socket, listener);
}

async function readAnswer(
  socket: Socket,
  listener: ReplyListener | undefined,
): Promise<unknown> {
  let buffer = "";
  let answer: unknown;
  let sawAnswer = false;
  let newline = -1;

  socket.setEncoding("utf8");

  for await (const socketChunk of socket) {
    buffer += String(socketChunk);
    newline = buffer.indexOf("\n");
    const isUnfinishedLineTooLong =
      newline < 0 && buffer.length > largestAnswerCharacters;

    if (isUnfinishedLineTooLong) {
      socket.destroy();
      throw new Error(
        "Background Chrome process sent a reply line that is too long.",
      );
    }

    while (newline >= 0) {
      const answerLine = buffer.slice(0, newline);

      buffer = buffer.slice(newline + 1);
      const hasAnswerLine = answerLine.length > 0;

      if (hasAnswerLine) {
        const nextAnswer = applyAnswerLine(answerLine, listener);

        // biome-ignore lint/plugin: an answer of null is still an answer
        if (nextAnswer !== undefined) {
          answer = nextAnswer;
          sawAnswer = true;
        }
      }

      newline = buffer.indexOf("\n");
    }
  }

  if (sawAnswer == false) {
    throw new Error("Background Chrome process closed before a reply.");
  }

  return answer;
}

function applyAnswerLine(
  answerLine: string,
  listener: ReplyListener | undefined,
): unknown {
  const message = requireFields(
    JSON.parse(answerLine),
    "Background Chrome process sent an empty line.",
  );
  const error = message["error"];
  const progress = message["progress"];

  if (typeof error == "string") {
    throw new Error(error);
  }

  // Older versions send this field too, so it keeps its name.
  if (message["holdOutdated"] == true) {
    throw new Error(processOutdatedMessage);
  }

  if (typeof progress == "string") {
    if (listener != null) {
      void listener.receive(progress);
    }

    return undefined;
  }

  if ("result" in message) {
    return message["result"];
  }

  return message;
}

function parseChatReply(unparsedReply: unknown): ChatReply {
  const message = requireFields(
    unparsedReply,
    "Background Chrome process sent a reply it could not read.",
  );
  const providerName = message["provider"];

  if (typeof providerName != "string") {
    throw new Error(
      "Background Chrome process sent a reply from an unknown provider.",
    );
  }

  if (
    providerName == "chatgpt" ||
    providerName == "claude" ||
    providerName == "gemini" ||
    providerName == "grok" ||
    providerName == "perplexity" ||
    providerName == "deepseek" ||
    providerName == "duck" ||
    providerName == "arena"
  ) {
    const chatReply: ChatReply = {
      provider: providerName,
      reply: requireString(message, "reply"),
      conversationUrl: requireString(message, "conversationUrl"),
    };
    const choices = parseChoices(message["choices"]);

    if (choices != null) {
      chatReply.choices = choices;
    }

    return chatReply;
  }

  throw new Error(
    "Background Chrome process sent a reply from an unknown provider.",
  );
}

// Reads the choices that came with a reply, such as Dot's reply chips.
function parseChoices(unparsedChoices: unknown): string[] | undefined {
  if (unparsedChoices == null) {
    return undefined;
  }

  if (Array.isArray(unparsedChoices) == false) {
    throw new Error(
      "Background Chrome process sent a reply it could not read.",
    );
  }

  const choices: string[] = [];

  for (const choice of unparsedChoices) {
    if (typeof choice != "string") {
      throw new Error(
        "Background Chrome process sent a reply it could not read.",
      );
    }

    choices.push(choice);
  }

  return choices;
}
