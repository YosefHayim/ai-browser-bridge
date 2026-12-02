// Keeps one connection to the bridge Chrome open for later commands.
// That Chrome is a separate profile, so a new command does not ask for permission.

import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createConnection, type Socket } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { AskTarget, AskTools, ChatReply } from "@/chat/ask-chatgpt.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  defaultChatScrolls,
  type FileChats,
  type ProjectAction,
  type ProjectEdit,
} from "@/providers/chatgpt/project-list.ts";
import {
  type AttachedChrome,
  PlaywrightChromeController,
} from "./attach-chrome.ts";
import { ensureBridgeChrome } from "./bridge-chrome.ts";
import type {
  AskLimits,
  HeldAsk,
  HoldAddress,
  HoldAnswer,
  HoldCall,
} from "./hold-call.ts";
import { runHoldWork } from "./hold-work.ts";

export type { AskLimits, HeldAsk, HoldAnswer, HoldCall };

export interface HeldAskAnswer {
  reply: ChatReply;
  openedHold: boolean;
}

const allowWaitMilliseconds = 120_000;

export class ChromeHold {
  private browser: AttachedChrome | undefined;
  private earlierAsk: Promise<void> = Promise.resolve();

  async handle(call: HoldCall, listener?: ReplyListener): Promise<unknown> {
    const previous = this.earlierAsk;
    let releaseEarlierAsk = markEarlierAskFinished;
    this.earlierAsk = new Promise((resolve) => {
      releaseEarlierAsk = resolve;
    });

    await previous;

    try {
      const browser = await this.openBrowser(call.address);

      return await runHoldWork(browser, call, listener);
    } finally {
      releaseEarlierAsk();
    }
  }

  private async openBrowser(address: HoldAddress): Promise<AttachedChrome> {
    if (this.browser != null) return this.browser;

    const endpoint = await chooseHoldEndpoint(address);
    const browser = await PlaywrightChromeController.connect({
      cdpUrl: endpoint,
      connectTimeoutMs: allowWaitMilliseconds,
    });

    this.browser = browser;

    return browser;
  }
}

export async function chooseHoldEndpoint(
  address: HoldAddress,
  startBridge: () => Promise<string> = ensureBridgeChrome,
): Promise<string> {
  if (address.cdpUrl != null) return address.cdpUrl;

  if (address.debugPort != null) return `http://127.0.0.1:${address.debugPort}`;

  return await startBridge();
}

export function chromeHoldSocketPath(): string {
  return join(homedir(), ".ai-browser-bridge", "chrome.sock");
}

export function parseHeldAsk(askLine: string): HeldAsk {
  let parsed: unknown;

  try {
    parsed = JSON.parse(askLine);
  } catch {
    throw new Error("Chrome hold received an ask it could not read.");
  }

  const askFields = readFields(parsed, "Chrome hold received an empty ask.");
  const limits = readFields(
    askFields["limits"],
    "Chrome hold received an ask without its limits.",
  );
  const target = readFields(
    askFields["target"],
    "Chrome hold received an ask without its target.",
  );
  const startNew = limits["startNew"];

  if (typeof startNew != "boolean") {
    throw new Error("Chrome hold received an ask without startNew.");
  }

  const heldAsk: HeldAsk = {
    repoRoot: readRequiredText(askFields, "repoRoot"),
    prompt: readRequiredText(askFields, "prompt"),
    speaker: readRequiredText(askFields, "speaker"),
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
  provider?: string,
): Promise<HeldAskAnswer> {
  const address: HoldAddress = {};

  if (request.limits.cdpUrl != null) address.cdpUrl = request.limits.cdpUrl;
  if (request.limits.debugPort != null) {
    address.debugPort = request.limits.debugPort;
  }
  const isProviderNamed = provider != null && provider.length > 0;

  if (isProviderNamed) address.provider = provider;

  const holdAnswer = await callThroughChromeHold(
    { kind: "ask", address, ask: request },
    listener,
  );

  return {
    reply: readChatReply(readReplyFields(holdAnswer.heldMessage)),
    openedHold: holdAnswer.openedHold,
  };
}

export async function callThroughChromeHold(
  call: HoldCall,
  listener?: ReplyListener,
): Promise<HoldAnswer> {
  const socketPath = chromeHoldSocketPath();
  let socket = await openHoldSocket(socketPath);
  let openedHold = false;

  if (socket == null) {
    startDetachedChromeHold();
    openedHold = true;
    socket = await waitForHoldSocket(socketPath);
  }

  const holdReply = await sendHoldCall(socket, call, listener);

  return { openedHold, heldMessage: holdReply };
}

export async function sendHeldAsk(
  socket: Socket,
  request: HeldAsk,
  listener?: ReplyListener,
): Promise<ChatReply> {
  const holdReply = await sendHoldCall(socket, request, listener);

  return readChatReply(readReplyFields(holdReply));
}

export async function sendHoldCall(
  socket: Socket,
  call: unknown,
  listener?: ReplyListener,
): Promise<unknown> {
  socket.write(`${JSON.stringify(call)}\n`);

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
    await setTimeout(200);
    socket = await openHoldSocket(socketPath);
  }

  if (socket == null) {
    throw new Error("The shared Chrome connection did not open.");
  }

  return socket;
}

async function readHeldResponse(
  socket: Socket,
  listener: ReplyListener | undefined,
): Promise<unknown> {
  var buffer = "";
  var reply: unknown;
  var sawReply = false;
  var newline = -1;

  socket.setEncoding("utf8");

  for await (const socketChunk of socket) {
    buffer += String(socketChunk);
    newline = buffer.indexOf("\n");

    while (newline >= 0) {
      const holdLine = buffer.slice(0, newline);

      buffer = buffer.slice(newline + 1);
      const hasHoldLine = holdLine.length > 0;

      if (hasHoldLine) {
        const nextReply = applyHoldLine(holdLine, listener);

        if (nextReply !== undefined) {
          reply = nextReply;
          sawReply = true;
        }
      }

      newline = buffer.indexOf("\n");
    }
  }

  if (sawReply == false) {
    throw new Error("Chrome hold closed before a reply.");
  }

  return reply;
}

function applyHoldLine(
  holdLine: string,
  listener: ReplyListener | undefined,
): unknown {
  const message = readFields(
    JSON.parse(holdLine),
    "Chrome hold sent an empty line.",
  );
  const error = message["error"];
  const progress = message["progress"];

  if (typeof error == "string") throw new Error(error);

  if (typeof progress == "string") {
    if (listener != null) void listener.receive(progress);

    return undefined;
  }

  if ("result" in message) return message["result"];

  return message;
}

function readReplyFields(unparsedReply: unknown): Record<string, unknown> {
  return readFields(
    unparsedReply,
    "Chrome hold sent a reply it could not read.",
  );
}

function readChatReply(message: Record<string, unknown>): ChatReply {
  const providerName = message["provider"];

  if (typeof providerName != "string") {
    throw new Error("Chrome hold sent a reply from an unknown provider.");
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
    return {
      sessionId: readRequiredText(message, "sessionId"),
      provider: providerName,
      reply: readRequiredText(message, "reply"),
      conversationUrl: readRequiredText(message, "conversationUrl"),
    };
  }

  throw new Error("Chrome hold sent a reply from an unknown provider.");
}

function readAskTarget(askTargetFields: Record<string, unknown>): AskTarget {
  const target: AskTarget = {};
  const query = readOptionalText(askTargetFields, "query");
  const model = readOptionalText(askTargetFields, "model");
  const reasoning = readOptionalText(askTargetFields, "reasoning");

  if (query != null) target.query = query;
  if (model != null) target.model = model;
  if (reasoning != null) target.reasoning = reasoning;

  const tools = readAskTools(askTargetFields["tools"]);

  if (tools != null) target.tools = tools;

  return target;
}

export function parseHoldCall(callLine: string): HoldCall {
  let parsed: unknown;

  try {
    parsed = JSON.parse(callLine);
  } catch {
    throw new Error("Chrome hold received a request it could not read.");
  }

  const callFields = readFields(
    parsed,
    "Chrome hold received an empty request.",
  );
  const callKind = callFields["kind"];
  const address = readHoldAddress(callFields["address"]);

  if (callKind == null || callKind == "ask") {
    let askMessage: unknown = callFields;

    if (callKind == "ask") askMessage = callFields["ask"];

    return {
      kind: "ask",
      address,
      ask: parseHeldAsk(JSON.stringify(askMessage)),
    };
  }

  if (callKind == "conversations") {
    return readQueryCall("conversations", address, callFields);
  }

  if (callKind == "thread") {
    return readQueryCall("thread", address, callFields);
  }

  if (callKind == "plugins") return { kind: "plugins", address };

  if (callKind == "projects") {
    return {
      kind: "projects",
      address,
      action: readProjectAction(callFields["action"]),
    };
  }

  throw new Error("Chrome hold received an unknown request.");
}

function readQueryCall(
  callKind: "conversations" | "thread",
  address: HoldAddress,
  callFields: Record<string, unknown>,
): HoldCall {
  const call: HoldCall = { kind: callKind, address };
  const query = readOptionalText(callFields, "query");

  if (query != null) call.query = query;

  return call;
}

function readHoldAddress(unparsedAddress: unknown): HoldAddress {
  if (unparsedAddress == null) return {};

  const addressFields = readFields(
    unparsedAddress,
    "Chrome hold received an empty address.",
  );
  const address: HoldAddress = {};
  const cdpUrl = readOptionalText(addressFields, "cdpUrl");
  const debugPort = readOptionalPort(addressFields, "debugPort");
  const provider = readOptionalText(addressFields, "provider");

  if (cdpUrl != null) address.cdpUrl = cdpUrl;
  if (debugPort != null) address.debugPort = debugPort;
  if (provider != null) address.provider = provider;

  return address;
}

function readProjectAction(unparsedAction: unknown): ProjectAction {
  const actionFields = readFields(
    unparsedAction,
    "Chrome hold received a project action it could not read.",
  );
  const actionName = readProjectName(actionFields["name"]);
  const dryRun = actionFields["dryRun"] == true;

  if (actionName == "file") {
    const filing: FileChats = {
      name: actionName,
      dryRun,
      scrolls: readScrolls(actionFields["scrolls"]),
    };
    const title = readOptionalText(actionFields, "title");

    if (title != null) filing.title = title;

    return filing;
  }

  const action: ProjectEdit = { name: actionName, dryRun };
  const project = readOptionalText(actionFields, "project");
  const nextName = readOptionalText(actionFields, "nextName");

  if (project != null) action.project = project;
  if (nextName != null) action.nextName = nextName;

  return action;
}

function readScrolls(unparsedScrolls: unknown): number {
  if (typeof unparsedScrolls != "number") return defaultChatScrolls;
  if (Number.isInteger(unparsedScrolls) == false) return defaultChatScrolls;
  const isScrollTooSmall = unparsedScrolls < 1;

  if (isScrollTooSmall) return defaultChatScrolls;

  return unparsedScrolls;
}

function readProjectName(unparsedName: unknown): ProjectAction["name"] {
  if (unparsedName == "list") return "list";
  if (unparsedName == "create") return "create";
  if (unparsedName == "rename") return "rename";
  if (unparsedName == "file") return "file";

  throw new Error("Chrome hold received an unknown project action.");
}

function readAskTools(unparsedTools: unknown): AskTools | undefined {
  if (unparsedTools == null) return undefined;

  const toolFields = readFields(
    unparsedTools,
    "Chrome hold received ask tools it could not read.",
  );
  const tools: AskTools = {
    search: toolFields["search"] == true,
    image: toolFields["image"] == true,
    research: toolFields["research"] == true,
  };
  const filePath = readOptionalText(toolFields, "filePath");

  if (filePath != null) tools.filePath = filePath;

  return tools;
}

function readFields(
  unparsedFields: unknown,
  failure: string,
): Record<string, unknown> {
  if (
    unparsedFields == null ||
    typeof unparsedFields != "object" ||
    Array.isArray(unparsedFields)
  ) {
    throw new Error(failure);
  }

  const copiedFields: Record<string, unknown> = {};

  for (const [key, field] of Object.entries(unparsedFields)) {
    copiedFields[key] = field;
  }

  return copiedFields;
}

function readRequiredText(
  fields: Record<string, unknown>,
  key: string,
): string {
  const field = fields[key];
  const isFieldMissing = typeof field != "string" || field.length == 0;

  if (isFieldMissing) {
    throw new Error(`Chrome hold is missing ${key}.`);
  }

  return field;
}

function readOptionalText(
  fields: Record<string, unknown>,
  key: string,
): string | undefined {
  const field = fields[key];

  if (field == null) return undefined;
  if (typeof field != "string") {
    throw new Error(`Chrome hold received ${key} as the wrong type.`);
  }

  return field;
}

function readOptionalPort(
  fields: Record<string, unknown>,
  key: string,
): number | undefined {
  const field = fields[key];

  if (field == null) return undefined;

  const isWholeNumber = typeof field == "number" && Number.isInteger(field);
  const isPort = isWholeNumber && field > 0;

  if (isPort == false) {
    throw new Error(`Chrome hold received ${key} as the wrong type.`);
  }

  return field;
}

function markEarlierAskFinished(): void {}
