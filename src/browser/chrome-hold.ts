// Keeps one Chrome debugging connection open for later asks.
// A new ask reuses that connection, so Chrome does not ask for Allow again.

import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createConnection, type Socket } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AskTarget, ChatReply } from "@/chat/ask-chatgpt.ts";
import { askChatGpt, createChatAsk } from "@/chat/ask-chatgpt.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import { ChatGptProvider } from "@/providers/chatgpt/provider.ts";
import {
  type AttachedChrome,
  type ChromeDebugAddress,
  PlaywrightChromeController,
} from "./attach-chrome.ts";

export interface AskLimits {
  startNew: boolean;
  timeoutMs?: number;
  conversationId?: string;
  cdpUrl?: string;
  debugPort?: number;
}

export interface HeldAsk {
  repoRoot: string;
  prompt: string;
  speaker: string;
  target: AskTarget;
  limits: AskLimits;
}

export interface HeldAskOutcome {
  reply: ChatReply;
  openedHold: boolean;
}

const allowWaitMilliseconds = 120_000;

export class ChromeHold {
  private browser: AttachedChrome | undefined;
  private earlierAsk: Promise<void> = Promise.resolve();

  async handle(request: HeldAsk, listener?: ReplyListener): Promise<ChatReply> {
    const previous = this.earlierAsk;
    let releaseEarlierAsk = markEarlierAskFinished;
    this.earlierAsk = new Promise((resolve) => {
      releaseEarlierAsk = resolve;
    });

    await previous;

    try {
      return await this.runAsk(request, listener);
    } finally {
      releaseEarlierAsk();
    }
  }

  async runAsk(request: HeldAsk, listener?: ReplyListener): Promise<ChatReply> {
    const browser = await this.openBrowser(request.limits);
    const provider = new ChatGptProvider();

    return await askChatGpt(
      { browser, provider, repoRoot: request.repoRoot },
      createChatAsk(
        request.prompt,
        request.limits.conversationId,
        request.limits.startNew,
        request.limits.timeoutMs,
        listener,
      ),
      request.speaker,
      request.target,
    );
  }

  private async openBrowser(limits: AskLimits): Promise<AttachedChrome> {
    if (this.browser != null) return this.browser;

    const address: ChromeDebugAddress = {
      connectTimeoutMs: allowWaitMilliseconds,
    };

    if (limits.cdpUrl != null) address.cdpUrl = limits.cdpUrl;
    if (limits.debugPort != null) address.debugPort = limits.debugPort;

    const browser = await PlaywrightChromeController.connect(address);

    this.browser = browser;

    return browser;
  }
}

export function chromeHoldSocketPath(): string {
  return join(homedir(), ".ai-browser-bridge", "chrome.sock");
}

export function parseHeldAsk(line: string): HeldAsk {
  let parsed: unknown;

  try {
    parsed = JSON.parse(line);
  } catch {
    throw new Error("Chrome hold received an ask it could not read.");
  }

  const record = readRecord(parsed, "Chrome hold received an empty ask.");
  const limits = readRecord(
    record["limits"],
    "Chrome hold received an ask without its limits.",
  );
  const target = readRecord(
    record["target"],
    "Chrome hold received an ask without its target.",
  );
  const startNew = limits["startNew"];

  if (typeof startNew != "boolean") {
    throw new Error("Chrome hold received an ask without startNew.");
  }

  const heldAsk: HeldAsk = {
    repoRoot: readRequiredText(record, "repoRoot"),
    prompt: readRequiredText(record, "prompt"),
    speaker: readRequiredText(record, "speaker"),
    target: readAskTarget(target),
    limits: { startNew },
  };
  const timeoutMs = readOptionalPort(limits, "timeoutMs");
  const conversationId = readOptionalText(limits, "conversationId");
  const cdpUrl = readOptionalText(limits, "cdpUrl");
  const debugPort = readOptionalPort(limits, "debugPort");

  if (timeoutMs != null) heldAsk.limits.timeoutMs = timeoutMs;
  if (conversationId != null) heldAsk.limits.conversationId = conversationId;
  if (cdpUrl != null) heldAsk.limits.cdpUrl = cdpUrl;
  if (debugPort != null) heldAsk.limits.debugPort = debugPort;

  return heldAsk;
}

export async function askThroughChromeHold(
  request: HeldAsk,
  listener?: ReplyListener,
): Promise<HeldAskOutcome> {
  const socketPath = chromeHoldSocketPath();
  let socket = await openHoldSocket(socketPath);
  let openedHold = false;

  if (socket == null) {
    startDetachedChromeHold();
    openedHold = true;
    socket = await waitForHoldSocket(socketPath);
  }

  const reply = await sendHeldAsk(socket, request, listener);

  return { reply, openedHold };
}

export async function sendHeldAsk(
  socket: Socket,
  request: HeldAsk,
  listener?: ReplyListener,
): Promise<ChatReply> {
  socket.write(`${JSON.stringify(request)}\n`);

  return await readHeldResponse(socket, listener);
}

export function startDetachedChromeHold(): void {
  const packageRoot = fileURLToPath(new URL("../..", import.meta.url));
  const tsxCli = join(packageRoot, "node_modules", "tsx", "dist", "cli.mjs");
  const holdScript = fileURLToPath(
    new URL("../cli/hold-chrome.ts", import.meta.url),
  );
  const child = spawn(process.execPath, [tsxCli, holdScript], {
    detached: true,
    stdio: "ignore",
    cwd: packageRoot,
  });

  child.unref();
}

export async function openHoldSocket(
  socketPath: string,
): Promise<Socket | undefined> {
  const parentDirectory = dirname(socketPath);

  await mkdir(parentDirectory, { recursive: true });

  return await new Promise((resolve) => {
    const socket = createConnection(socketPath);

    socket.once("connect", reportOpen);
    socket.once("error", reportClosed);

    function reportOpen(): void {
      socket.off("error", reportClosed);
      resolve(socket);
    }

    function reportClosed(): void {
      socket.destroy();
      resolve(undefined);
    }
  });
}

async function waitForHoldSocket(socketPath: string): Promise<Socket> {
  const deadline = Date.now() + allowWaitMilliseconds;
  var socket = await openHoldSocket(socketPath);

  while (socket == null && Date.now() < deadline) {
    await delay(200);
    socket = await openHoldSocket(socketPath);
  }

  if (socket == null) {
    throw new Error(
      "Chrome did not keep the debugging connection open. Click Allow if Chrome is asking.",
    );
  }

  return socket;
}

async function readHeldResponse(
  socket: Socket,
  listener: ReplyListener | undefined,
): Promise<ChatReply> {
  var buffer = "";
  var reply: ChatReply | undefined;
  var newline = -1;

  socket.setEncoding("utf8");

  for await (const chunk of socket) {
    buffer += String(chunk);
    newline = buffer.indexOf("\n");

    while (newline >= 0) {
      const line = buffer.slice(0, newline);

      buffer = buffer.slice(newline + 1);

      if (line.length > 0) {
        const nextReply = applyHoldLine(line, listener);

        if (nextReply != null) reply = nextReply;
      }

      newline = buffer.indexOf("\n");
    }
  }

  if (reply == null) {
    throw new Error("Chrome hold closed before a reply.");
  }

  return reply;
}

function applyHoldLine(
  line: string,
  listener: ReplyListener | undefined,
): ChatReply | undefined {
  const message = readRecord(
    JSON.parse(line),
    "Chrome hold sent an empty line.",
  );
  const error = message["error"];
  const progress = message["progress"];

  if (typeof error == "string") throw new Error(error);

  if (typeof progress == "string") {
    if (listener != null) void listener.receive(progress);

    return undefined;
  }

  return readChatReply(message);
}

function readChatReply(message: Record<string, unknown>): ChatReply {
  const provider = message["provider"];

  if (provider != "chatgpt") {
    throw new Error("Chrome hold sent a reply from an unknown provider.");
  }

  return {
    sessionId: readRequiredText(message, "sessionId"),
    provider: "chatgpt",
    reply: readRequiredText(message, "reply"),
    conversationUrl: readRequiredText(message, "conversationUrl"),
  };
}

function readAskTarget(record: Record<string, unknown>): AskTarget {
  const target: AskTarget = {};
  const query = readOptionalText(record, "query");
  const model = readOptionalText(record, "model");
  const reasoning = readOptionalText(record, "reasoning");

  if (query != null) target.query = query;
  if (model != null) target.model = model;
  if (reasoning != null) target.reasoning = reasoning;

  return target;
}

function readRecord(value: unknown, failure: string): Record<string, unknown> {
  if (value == null || typeof value != "object" || Array.isArray(value)) {
    throw new Error(failure);
  }

  const record: Record<string, unknown> = {};

  for (const [key, field] of Object.entries(value)) {
    record[key] = field;
  }

  return record;
}

function readRequiredText(
  record: Record<string, unknown>,
  key: string,
): string {
  const value = record[key];

  if (typeof value != "string" || value.length == 0) {
    throw new Error(`Chrome hold is missing ${key}.`);
  }

  return value;
}

function readOptionalText(
  record: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = record[key];

  if (value == null) return undefined;
  if (typeof value != "string") {
    throw new Error(`Chrome hold received ${key} as the wrong type.`);
  }

  return value;
}

function readOptionalPort(
  record: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = record[key];

  if (value == null) return undefined;

  const isWholeNumber = typeof value == "number" && Number.isInteger(value);
  const isPort = isWholeNumber && value > 0;

  if (isPort == false) {
    throw new Error(`Chrome hold received ${key} as the wrong type.`);
  }

  return value;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

function markEarlierAskFinished(): void {}
