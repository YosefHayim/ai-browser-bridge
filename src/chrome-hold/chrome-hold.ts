// Keeps one connection to the bridge Chrome open for later commands.
// That Chrome is a separate profile, so a new command does not ask for permission.
// Calls for different sites run at the same time; calls for one site wait their turn.
// A new ChatGPT ask in its own tab passes its turn once ChatGPT names its chat.

import { spawn } from "node:child_process";
import { createConnection, type Socket } from "node:net";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  type AttachedChrome,
  PlaywrightChromeController,
} from "@/browser/attach-chrome.ts";
import {
  BRIDGE_DEBUG_PORT,
  openBridgeChrome,
} from "@/browser/bridge-chrome.ts";
import { isLoopbackCdpUrl, isPortNumber } from "@/browser/cdp-address.ts";
import type { AskTarget, AskTools, ChatReply } from "@/chat/ask-chatgpt.ts";
import {
  type DetachedAsk,
  pickDetachedAsk,
} from "@/chat/detached-ask-chatgpt.ts";
import {
  defaultDotTaskTimeoutMilliseconds,
  openDotSession,
} from "@/chat/dot-task.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import { webhookUrlVariable } from "@/cli/settings.ts";
import { realReplyClock } from "@/common/wait-clock.ts";
import { pickChatDeskAction } from "@/providers/chatgpt/chat-desk.ts";
import {
  isExactConversationId,
  unsavedConversationPrefix,
} from "@/providers/chatgpt/chatgpt-conversations.ts";
import {
  DEFAULT_CHAT_SCROLLS,
  type FileChats,
  type ProjectAction,
  type ProjectEdit,
} from "@/providers/chatgpt/project-list.ts";
import {
  pickReplyStatus,
  type ReplyStatus,
} from "@/providers/chatgpt/reply-status.ts";
import {
  type DesignActionExtras,
  pickDesignAction,
} from "@/providers/design/design-action.ts";
import { pickFlowAction } from "@/providers/flow/flow-action.ts";
import { openNamedSite } from "@/providers/sites/open-site.ts";
import { type DotHoldAction, pickDotHoldAction } from "./dot-hold-call.ts";
import {
  DotQueueRunner,
  getDotQueueFolder,
  pickDotPacingMilliseconds,
} from "./dot-queue-runner.ts";
import type {
  ChatDeskCall,
  ConversationsCall,
  HeldAsk,
  HoldAddress,
  HoldAnswer,
  HoldCall,
  HoldRequest,
  ReplyStatusCall,
  ReplyStatusRequest,
  RetryCall,
  RetryRequest,
  ThreadCall,
} from "./hold-call.ts";
import {
  type ChromeHoldLocation,
  getChromeHoldLocation,
} from "./hold-location.ts";
import { checkHoldProof } from "./hold-proof.ts";
import { holdOutdatedMessage } from "./hold-version.ts";
import { runHoldWork } from "./hold-work.ts";
import { SiteLanes } from "./site-lanes.ts";

export interface HeldAskAnswer {
  reply: ChatReply;
  openedHold: boolean;
}

const allowWaitMilliseconds = 120_000;
// At most this many new ChatGPT asks reply in their own tabs at once.
const askTabLimit = 3;

export class ChromeHold {
  // One connection per Chrome, by its address.
  private readonly connectingBrowsers = new Map<
    string,
    Promise<AttachedChrome>
  >();
  private readonly siteLanes = new SiteLanes(askTabLimit);
  readonly dotQueue: DotQueueRunner;

  // The Dot queue runs in this hold. A test passes a runner of its own.
  constructor(dotQueue?: DotQueueRunner) {
    this.dotQueue = dotQueue ?? this.createDotQueue();
  }

  async runHoldCall(
    call: HoldCall,
    listener?: ReplyListener,
    pauseSignal?: AbortSignal,
  ): Promise<unknown> {
    // Queue calls are answered from memory and the queue's files. They take no
    // lane and open no Chrome, so a waiting command never queues behind a task.
    if (call.kind == "dot") {
      return await this.dotQueue.answerDotCall(call.dot, call.address);
    }

    const usesSeparateTab =
      call.kind == "ask" && call.ask.limits.separateTab == true;
    const turn = await this.siteLanes.takeTurn(
      pickSiteLane(call),
      usesSeparateTab,
    );

    try {
      const browser = await this.openBrowser(call.address);

      return await runHoldWork(browser, call, {
        listener,
        pauseSignal,
        passTurn: turn.passTurn,
      });
    } finally {
      turn.finish();
    }
  }

  // The queue sends one task at a time. Its typing takes the ChatGPT lane for
  // that short step only, and the long wait for Dot holds no lane.
  private createDotQueue(): DotQueueRunner {
    const hold = this;

    async function sendInChatGptLane(
      sendWork: () => Promise<void>,
    ): Promise<void> {
      const turn = await hold.siteLanes.takeTurn("chatgpt", false);

      try {
        await sendWork();
      } finally {
        turn.finish();
      }
    }

    return new DotQueueRunner(getDotQueueFolder(), {
      clock: realReplyClock,
      timeoutMs: defaultDotTaskTimeoutMilliseconds,
      pickPacingMilliseconds: pickDotPacingMilliseconds,
      async openSession(address) {
        const browser = await hold.openBrowser(address);

        return await openDotSession(browser, sendInChatGptLane, realReplyClock);
      },
    });
  }

  // Calls for one Chrome that arrive together share one connect, so it opens once.
  private async openBrowser(address: HoldAddress): Promise<AttachedChrome> {
    const chromeAddress = pickChromeAddress(address);
    let connectingBrowser = this.connectingBrowsers.get(chromeAddress);

    if (connectingBrowser == null) {
      connectingBrowser = this.connectBrowser(address);
      this.connectingBrowsers.set(chromeAddress, connectingBrowser);
    }

    try {
      return await connectingBrowser;
    } catch (error) {
      this.connectingBrowsers.delete(chromeAddress);
      throw error;
    }
  }

  private async connectBrowser(address: HoldAddress): Promise<AttachedChrome> {
    const endpoint = await chooseHoldEndpoint(address);
    const browser = await PlaywrightChromeController.connect({
      cdpUrl: endpoint,
      connectTimeoutMs: allowWaitMilliseconds,
    });

    // A closed Chrome leaves a dead handle. The next call connects again.
    browser.onDisconnected(() => {
      this.connectingBrowsers.delete(pickChromeAddress(address));
    });

    return browser;
  }
}

// One written form per Chrome, so "--debug-port 9333", its web address and no
// address at all all mean the bridge Chrome.
function pickChromeAddress(address: HoldAddress): string {
  if (address.cdpUrl != null) {
    return new URL(address.cdpUrl).href;
  }

  const debugPort = address.debugPort ?? BRIDGE_DEBUG_PORT;

  return new URL(`http://127.0.0.1:${debugPort}`).href;
}

// Flow and Design have their own tabs. Every chat call uses its site's tab.
export function pickSiteLane(call: HoldCall): string {
  if (call.kind == "flow") {
    return "flow";
  }

  if (call.kind == "design") {
    return "design";
  }

  return openNamedSite(call.address.provider).id;
}

// Several commands may start at once. Opening the hold first stops each one
// from starting a hold of its own.
export async function startChromeHoldIfClosed(): Promise<void> {
  const holdLocation = await getChromeHoldLocation();
  const openSocket = await openCheckedHoldSocket(holdLocation);

  if (openSocket != null) {
    openSocket.destroy();
    return;
  }

  startDetachedChromeHold();

  const startedSocket = await waitForHoldSocket(holdLocation);

  startedSocket.destroy();
}

export async function chooseHoldEndpoint(
  address: HoldAddress,
  startBridge: () => Promise<string> = openBridgeChrome,
): Promise<string> {
  if (address.cdpUrl != null) {
    return address.cdpUrl;
  }

  if (address.debugPort != null) {
    return `http://127.0.0.1:${address.debugPort}`;
  }

  return await startBridge();
}

export function parseHeldAsk(askLine: string): HeldAsk {
  let parsed: unknown;

  try {
    parsed = JSON.parse(askLine);
  } catch {
    throw new Error("Chrome hold received an ask it could not read.");
  }

  const askFields = pickFields(parsed, "Chrome hold received an empty ask.");
  const limits = pickFields(
    askFields["limits"],
    "Chrome hold received an ask without its limits.",
  );
  const target = pickFields(
    askFields["target"],
    "Chrome hold received an ask without its target.",
  );
  const startNew = limits["startNew"];

  if (typeof startNew != "boolean") {
    throw new Error("Chrome hold received an ask without startNew.");
  }

  const heldAsk: HeldAsk = {
    prompt: pickRequiredString(askFields, "prompt"),
    target: pickAskTarget(target),
    limits: { startNew },
  };
  const timeoutMs = pickOptionalWholeNumber(limits, "timeoutMs");
  const conversationId = pickOptionalString(limits, "conversationId");
  const cdpUrl = pickOptionalCdpUrl(limits);
  const debugPort = pickOptionalPort(limits, "debugPort");

  if (timeoutMs != null) {
    heldAsk.limits.timeoutMs = timeoutMs;
  }

  if (conversationId != null) {
    heldAsk.limits.conversationId = conversationId;
  }

  if (cdpUrl != null) {
    heldAsk.limits.cdpUrl = cdpUrl;
  }

  if (debugPort != null) {
    heldAsk.limits.debugPort = debugPort;
  }

  const detach = limits["detach"];
  const isDetachUnreadable = detach != null && typeof detach != "boolean";

  if (isDetachUnreadable) {
    throw new Error("Chrome hold received an ask it could not read.");
  }

  if (detach == true) {
    heldAsk.limits.detach = true;
  }

  const separateTab = limits["separateTab"];
  const isSeparateTabUnreadable =
    separateTab != null && typeof separateTab != "boolean";

  if (isSeparateTabUnreadable) {
    throw new Error("Chrome hold received an ask it could not read.");
  }

  // Only a new chat gets its own tab, so two tabs never type into one chat.
  const isSeparateTabForOpenChat = separateTab == true && startNew == false;

  if (isSeparateTabForOpenChat) {
    throw new Error(
      "Chrome hold received a separate-tab ask for an open chat.",
    );
  }

  if (separateTab == true) {
    heldAsk.limits.separateTab = true;
  }

  return heldAsk;
}

export async function askThroughChromeHold(
  request: HeldAsk,
  listener?: ReplyListener,
  provider?: string,
): Promise<HeldAskAnswer> {
  const address: HoldAddress = {};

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

  const holdAnswer = await callThroughChromeHold(
    { kind: "ask", address, ask: request },
    listener,
  );

  return {
    reply: pickChatReply(pickReplyFields(holdAnswer.heldMessage)),
    openedHold: holdAnswer.openedHold,
  };
}

export async function askDetachedThroughChromeHold(
  request: HeldAsk,
): Promise<DetachedAsk> {
  const address: HoldAddress = { provider: "chatgpt" };

  if (request.limits.cdpUrl != null) {
    address.cdpUrl = request.limits.cdpUrl;
  }

  if (request.limits.debugPort != null) {
    address.debugPort = request.limits.debugPort;
  }

  const holdAnswer = await callThroughChromeHold({
    kind: "ask",
    address,
    ask: request,
  });

  return pickDetachedAsk(holdAnswer.heldMessage);
}

export async function retryThroughChromeHold(
  request: RetryRequest,
  listener?: ReplyListener,
): Promise<HeldAskAnswer> {
  const holdAnswer = await callThroughChromeHold(request, listener);

  return {
    reply: pickChatReply(pickReplyFields(holdAnswer.heldMessage)),
    openedHold: holdAnswer.openedHold,
  };
}

// The stop signal closes the hold socket, so a wait that ran out of time can
// end while the hold is still busy with an earlier call.
export async function getReplyStatusThroughChromeHold(
  request: ReplyStatusRequest,
  stopSignal: AbortSignal,
): Promise<ReplyStatus> {
  const holdAnswer = await callThroughChromeHold(
    request,
    undefined,
    stopSignal,
  );

  return pickReplyStatus(holdAnswer.heldMessage);
}

// Dot queue calls are answered by the hold from memory, so the stop signal is
// all they need besides the action.
export async function callDotThroughChromeHold(
  address: HoldAddress,
  dotAction: DotHoldAction,
  stopSignal?: AbortSignal,
): Promise<unknown> {
  const holdAnswer = await callThroughChromeHold(
    { kind: "dot", address, dot: dotAction },
    undefined,
    stopSignal,
  );

  return holdAnswer.heldMessage;
}

export async function callThroughChromeHold(
  request: HoldRequest,
  listener?: ReplyListener,
  stopSignal?: AbortSignal,
): Promise<HoldAnswer> {
  stopSignal?.throwIfAborted();

  const holdLocation = await getChromeHoldLocation();
  let socket = await openCheckedHoldSocket(holdLocation);
  let openedHold = false;

  if (socket == null) {
    startDetachedChromeHold();
    openedHold = true;
    socket = await waitForHoldSocket(holdLocation);
  }

  let openSocket = socket;

  function closeStoppedSocket(): void {
    openSocket.destroy(new Error("Stopped waiting for the Chrome hold."));
  }

  async function openFreshHoldSocket(): Promise<Socket> {
    startDetachedChromeHold();
    openedHold = true;
    openSocket = await waitForHoldSocket(holdLocation);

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
    const holdReply = await sendHoldCallToCurrentHold(
      openSocket,
      request,
      listener,
      openFreshHoldSocket,
    );

    return { openedHold, heldMessage: holdReply };
  } finally {
    stopSignal?.removeEventListener("abort", closeStoppedSocket);
  }
}

// A hold that finds a newer package on disk answers that it is out of date
// and runs nothing. The call goes once more, to a hold started from the new files.
export async function sendHoldCallToCurrentHold(
  socket: Socket,
  call: unknown,
  listener: ReplyListener | undefined,
  openFreshHoldSocket: () => Promise<Socket>,
): Promise<unknown> {
  try {
    return await sendHoldCall(socket, call, listener);
  } catch (error) {
    const isHoldOutdated =
      error instanceof Error && error.message == holdOutdatedMessage;

    if (!isHoldOutdated) {
      throw error;
    }
  }

  const freshSocket = await openFreshHoldSocket();

  return await sendHoldCall(freshSocket, call, listener);
}

export async function sendHoldCall(
  socket: Socket,
  call: unknown,
  listener?: ReplyListener,
): Promise<unknown> {
  socket.write(`${JSON.stringify(call)}\n`);

  return await getHeldReply(socket, listener);
}

export function startDetachedChromeHold(): void {
  // From source the hold script is TypeScript and runs through tsx.
  // The npm package runs the built hold-chrome.mjs that sits beside this file.
  const isRunningFromTypeScript = import.meta.url.endsWith(".ts");

  if (isRunningFromTypeScript) {
    const packageRoot = fileURLToPath(new URL("../..", import.meta.url));
    const tsxCli = join(packageRoot, "node_modules", "tsx", "dist", "cli.mjs");
    const holdScript = fileURLToPath(
      new URL("./hold-chrome.ts", import.meta.url),
    );
    const typeScriptHold = spawn(process.execPath, [tsxCli, holdScript], {
      detached: true,
      stdio: "ignore",
      cwd: packageRoot,
      env: createChromeHoldEnvironment(process.env),
    });

    typeScriptHold.unref();
    return;
  }

  const builtHoldScript = fileURLToPath(
    new URL("./hold-chrome.mjs", import.meta.url),
  );
  const builtHold = spawn(process.execPath, [builtHoldScript], {
    detached: true,
    stdio: "ignore",
    env: createChromeHoldEnvironment(process.env),
  });

  builtHold.unref();
}

// The hold lives on after this command and never sends webhooks, so it does not
// keep a webhook address that may hold a secret.
export function createChromeHoldEnvironment(
  commandEnvironment: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  const holdEnvironment = { ...commandEnvironment };

  delete holdEnvironment[webhookUrlVariable];

  return holdEnvironment;
}

export async function openHoldSocket(
  socketPath: string,
): Promise<Socket | undefined> {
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

// Opens the hold socket and checks the hold's proof before anything is sent.
// Undefined means no hold is listening yet.
export async function openCheckedHoldSocket(
  holdLocation: ChromeHoldLocation,
): Promise<Socket | undefined> {
  const socket = await openHoldSocket(holdLocation.socketPath);

  if (socket == null) {
    return undefined;
  }

  await checkHoldProof(socket, holdLocation.holdKey);

  return socket;
}

async function waitForHoldSocket(
  holdLocation: ChromeHoldLocation,
): Promise<Socket> {
  const deadline = Date.now() + allowWaitMilliseconds;
  let socket = await openCheckedHoldSocket(holdLocation);

  while (socket == null && Date.now() < deadline) {
    await setTimeout(200);
    socket = await openCheckedHoldSocket(holdLocation);
  }

  if (socket == null) {
    throw new Error("The shared Chrome connection did not open.");
  }

  return socket;
}

// A reply with generated pages or many files can be large, but never this large.
const largestHoldReplyCharacters = 16 * 1024 * 1024;

async function getHeldReply(
  socket: Socket,
  listener: ReplyListener | undefined,
): Promise<unknown> {
  let buffer = "";
  let reply: unknown;
  let sawReply = false;
  let newline = -1;

  socket.setEncoding("utf8");

  for await (const socketChunk of socket) {
    buffer += String(socketChunk);
    newline = buffer.indexOf("\n");
    const isUnfinishedLineTooLong =
      newline < 0 && buffer.length > largestHoldReplyCharacters;

    if (isUnfinishedLineTooLong) {
      socket.destroy();
      throw new Error("Chrome hold sent a reply line that is too long.");
    }

    while (newline >= 0) {
      const holdLine = buffer.slice(0, newline);

      buffer = buffer.slice(newline + 1);
      const hasHoldLine = holdLine.length > 0;

      if (hasHoldLine) {
        const nextReply = applyHoldLine(holdLine, listener);

        // biome-ignore lint/plugin: a reply of null is still a reply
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
  const message = pickFields(
    JSON.parse(holdLine),
    "Chrome hold sent an empty line.",
  );
  const error = message["error"];
  const progress = message["progress"];

  if (typeof error == "string") {
    throw new Error(error);
  }

  if (message["holdOutdated"] == true) {
    throw new Error(holdOutdatedMessage);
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

function pickReplyFields(unparsedReply: unknown): Record<string, unknown> {
  return pickFields(
    unparsedReply,
    "Chrome hold sent a reply it could not read.",
  );
}

function pickChatReply(message: Record<string, unknown>): ChatReply {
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
    const chatReply: ChatReply = {
      provider: providerName,
      reply: pickRequiredString(message, "reply"),
      conversationUrl: pickRequiredString(message, "conversationUrl"),
    };
    const choices = pickOptionalWords(message, "choices");

    if (choices != null) {
      chatReply.choices = choices;
    }

    return chatReply;
  }

  throw new Error("Chrome hold sent a reply from an unknown provider.");
}

// Reads a list of strings the hold sent, such as Dot's reply chips.
function pickOptionalWords(
  fields: Record<string, unknown>,
  key: string,
): string[] | undefined {
  const listedWords = fields[key];

  if (listedWords == null) {
    return undefined;
  }

  if (Array.isArray(listedWords) == false) {
    throw new Error("Chrome hold sent a reply it could not read.");
  }

  const words: string[] = [];

  for (const word of listedWords) {
    if (typeof word != "string") {
      throw new Error("Chrome hold sent a reply it could not read.");
    }

    words.push(word);
  }

  return words;
}

function pickAskTarget(askTargetFields: Record<string, unknown>): AskTarget {
  const target: AskTarget = {};
  const query = pickOptionalString(askTargetFields, "query");
  const model = pickOptionalString(askTargetFields, "model");
  const reasoning = pickOptionalString(askTargetFields, "reasoning");
  const mode = pickOptionalString(askTargetFields, "mode");
  const stop = askTargetFields["stop"] == true;

  if (query != null) {
    target.query = query;
  }

  if (model != null) {
    target.model = model;
  }

  if (reasoning != null) {
    target.reasoning = reasoning;
  }

  if (mode != null && mode.length > 0) {
    target.mode = mode;
  }

  if (stop) {
    target.stop = true;
  }

  const tools = pickAskTools(askTargetFields["tools"]);

  if (tools != null) {
    target.tools = tools;
  }

  return target;
}

export function parseHoldCall(callLine: string): HoldCall {
  let parsed: unknown;

  try {
    parsed = JSON.parse(callLine);
  } catch {
    throw new Error("Chrome hold received a request it could not read.");
  }

  const callFields = pickFields(
    parsed,
    "Chrome hold received an empty request.",
  );
  const callKind = callFields["kind"];
  const address = pickHoldAddress(callFields["address"]);

  if (callKind == null || callKind == "ask") {
    let askMessage: unknown = callFields;

    if (callKind == "ask") {
      askMessage = callFields["ask"];
    }

    return {
      kind: "ask",
      address,
      ask: parseHeldAsk(JSON.stringify(askMessage)),
    };
  }

  if (callKind == "conversations") {
    return pickConversationsCall(address, callFields);
  }

  if (callKind == "thread") {
    return pickThreadCall(address, callFields);
  }

  if (callKind == "retry") {
    return pickRetryCall(address, callFields);
  }

  if (callKind == "reply-status") {
    return pickReplyStatusCall(address, callFields);
  }

  if (callKind == "projects") {
    return {
      kind: "projects",
      address,
      action: pickProjectAction(callFields["action"]),
    };
  }

  if (callKind == "dot") {
    return { kind: "dot", address, dot: pickDotHoldAction(callFields["dot"]) };
  }

  if (callKind == "desk") {
    const deskCall: ChatDeskCall = {
      kind: "desk",
      address,
      deskAction: pickChatDeskAction(pickWordList(callFields, "deskWords")),
    };
    const connectorUrl = pickOptionalString(callFields, "connectorUrl");

    if (connectorUrl != null) {
      deskCall.connectorUrl = connectorUrl;
    }

    return deskCall;
  }

  if (callKind == "flow") {
    return {
      kind: "flow",
      address,
      flowAction: pickFlowAction(
        pickWordList(callFields, "flowWords"),
        pickFilePaths(callFields),
        pickOptionalString(callFields, "flowDirectory"),
      ),
    };
  }

  if (callKind == "design") {
    return {
      kind: "design",
      address,
      designAction: pickDesignAction(
        pickWordList(callFields, "designWords"),
        pickDesignExtras(callFields),
      ),
    };
  }

  throw new Error("Chrome hold received an unknown request.");
}

// Retry clicks on a page, so it reaches only a tab that shows this exact id.
function pickRetryCall(
  address: HoldAddress,
  fields: Record<string, unknown>,
): RetryCall {
  const conversationId = fields["query"];
  const isConversationId =
    typeof conversationId == "string" && isExactConversationId(conversationId);

  if (isConversationId == false) {
    throw new Error("Chrome hold received a retry without a conversation id.");
  }

  const retryCall: RetryCall = { kind: "retry", address, conversationId };
  const replyTimeoutMs = pickOptionalWholeNumber(fields, "replyTimeoutMs");

  if (replyTimeoutMs != null) {
    retryCall.replyTimeoutMs = replyTimeoutMs;
  }

  return retryCall;
}

// Wait reads only saved chats, so an id the page made up before saving is refused.
function pickReplyStatusCall(
  address: HoldAddress,
  fields: Record<string, unknown>,
): ReplyStatusCall {
  const conversationId = fields["query"];
  const isSavedConversationId =
    typeof conversationId == "string" &&
    isExactConversationId(conversationId) &&
    conversationId.startsWith(unsavedConversationPrefix) == false;

  if (isSavedConversationId == false) {
    throw new Error("Chrome hold received a wait without a conversation id.");
  }

  return { kind: "reply-status", address, conversationId };
}

function pickWordList(fields: Record<string, unknown>, key: string): string[] {
  const listedWords = fields[key];

  if (Array.isArray(listedWords) == false) {
    throw new Error("Chrome hold received a request it could not read.");
  }

  const words: string[] = [];

  for (const word of listedWords) {
    if (typeof word != "string") {
      throw new Error("Chrome hold received a request it could not read.");
    }

    words.push(word);
  }

  return words;
}

function pickDesignExtras(fields: Record<string, unknown>): DesignActionExtras {
  const extras: DesignActionExtras = {};
  const designPrompt = pickOptionalString(fields, "designPrompt");
  const designEffort = pickOptionalString(fields, "designEffort");
  const filePaths = pickFilePaths(fields);

  const designTemplate = pickOptionalString(fields, "designTemplate");
  const designConversation = pickOptionalString(fields, "designConversation");
  const designWaitMilliseconds = pickOptionalNumber(
    fields,
    "designWaitMilliseconds",
  );

  if (designPrompt != null) {
    extras.prompt = designPrompt;
  }

  if (designEffort != null) {
    extras.effort = designEffort;
  }

  if (filePaths != null) {
    extras.filePaths = filePaths;
  }

  if (designTemplate != null && designTemplate.length > 0) {
    extras.template = designTemplate;
  }

  if (designConversation != null && designConversation.length > 0) {
    extras.conversationId = designConversation;
  }

  if (designWaitMilliseconds != null) {
    extras.waitMilliseconds = designWaitMilliseconds;
  }

  return extras;
}

function pickConversationsCall(
  address: HoldAddress,
  fields: Record<string, unknown>,
): ConversationsCall {
  const conversationsCall: ConversationsCall = {
    kind: "conversations",
    address,
  };
  const query = pickOptionalString(fields, "query");

  if (query != null) {
    conversationsCall.query = query;
  }

  return conversationsCall;
}

function pickThreadCall(
  address: HoldAddress,
  fields: Record<string, unknown>,
): ThreadCall {
  const threadCall: ThreadCall = { kind: "thread", address };
  const query = pickOptionalString(fields, "query");

  if (query != null) {
    threadCall.query = query;
  }

  // biome-ignore lint/plugin: only a real true asks for the saved copy, not "1" or 1
  if (fields["readsSavedCopy"] === true) {
    threadCall.readsSavedCopy = true;
  }

  return threadCall;
}

function pickHoldAddress(unparsedAddress: unknown): HoldAddress {
  if (unparsedAddress == null) {
    return {};
  }

  const addressFields = pickFields(
    unparsedAddress,
    "Chrome hold received an empty address.",
  );
  const address: HoldAddress = {};
  const cdpUrl = pickOptionalCdpUrl(addressFields);
  const debugPort = pickOptionalPort(addressFields, "debugPort");
  const provider = pickOptionalString(addressFields, "provider");

  if (cdpUrl != null) {
    address.cdpUrl = cdpUrl;
  }

  if (debugPort != null) {
    address.debugPort = debugPort;
  }

  if (provider != null) {
    address.provider = provider;
  }

  return address;
}

function pickProjectAction(unparsedAction: unknown): ProjectAction {
  const actionFields = pickFields(
    unparsedAction,
    "Chrome hold received a project action it could not read.",
  );
  const actionName = pickProjectName(actionFields["name"]);
  const dryRun = actionFields["dryRun"] == true;

  if (actionName == "file") {
    const filing: FileChats = {
      name: actionName,
      dryRun,
      scrolls: pickScrolls(actionFields["scrolls"]),
    };
    const title = pickOptionalString(actionFields, "title");

    if (title != null) {
      filing.title = title;
    }

    return filing;
  }

  const action: ProjectEdit = { name: actionName, dryRun };
  const project = pickOptionalString(actionFields, "project");
  const nextName = pickOptionalString(actionFields, "nextName");

  if (project != null) {
    action.project = project;
  }

  if (nextName != null) {
    action.nextName = nextName;
  }

  return action;
}

function pickScrolls(unparsedScrolls: unknown): number {
  if (typeof unparsedScrolls != "number") {
    return DEFAULT_CHAT_SCROLLS;
  }

  if (Number.isInteger(unparsedScrolls) == false) {
    return DEFAULT_CHAT_SCROLLS;
  }

  const isScrollTooSmall = unparsedScrolls < 1;

  if (isScrollTooSmall) {
    return DEFAULT_CHAT_SCROLLS;
  }

  return unparsedScrolls;
}

function pickProjectName(unparsedName: unknown): ProjectAction["name"] {
  if (unparsedName == "list") {
    return "list";
  }

  if (unparsedName == "create") {
    return "create";
  }

  if (unparsedName == "rename") {
    return "rename";
  }

  if (unparsedName == "file") {
    return "file";
  }

  throw new Error("Chrome hold received an unknown project action.");
}

function pickAskTools(unparsedTools: unknown): AskTools | undefined {
  if (unparsedTools == null) {
    return undefined;
  }

  const toolFields = pickFields(
    unparsedTools,
    "Chrome hold received ask tools it could not read.",
  );
  const tools: AskTools = {
    search: toolFields["search"] == true,
    image: toolFields["image"] == true,
    research: toolFields["research"] == true,
  };
  const filePaths = pickFilePaths(toolFields);

  if (filePaths != null) {
    tools.filePaths = filePaths;
  }

  return tools;
}

function pickFields(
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

function pickRequiredString(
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

function pickFilePaths(
  fields: Record<string, unknown>,
): readonly string[] | undefined {
  const listedPaths = fields["filePaths"];

  if (listedPaths == null) {
    return undefined;
  }

  if (Array.isArray(listedPaths) == false) {
    throw new Error("Chrome hold received filePaths as the wrong type.");
  }

  const filePaths: string[] = [];

  for (const filePath of listedPaths) {
    if (typeof filePath != "string") {
      throw new Error("Chrome hold received filePaths as the wrong type.");
    }

    filePaths.push(filePath);
  }

  if (filePaths.length == 0) {
    return undefined;
  }

  return filePaths;
}

function pickOptionalNumber(
  fields: Record<string, unknown>,
  key: string,
): number | undefined {
  const field = fields[key];

  if (field == null) {
    return undefined;
  }

  if (typeof field != "number" || Number.isFinite(field) == false) {
    throw new Error(`Chrome hold received ${key} as the wrong type.`);
  }

  return field;
}

function pickOptionalString(
  fields: Record<string, unknown>,
  key: string,
): string | undefined {
  const field = fields[key];

  if (field == null) {
    return undefined;
  }

  if (typeof field != "string") {
    throw new Error(`Chrome hold received ${key} as the wrong type.`);
  }

  return field;
}

function pickOptionalWholeNumber(
  fields: Record<string, unknown>,
  key: string,
): number | undefined {
  const field = fields[key];

  if (field == null) {
    return undefined;
  }

  const isPositiveWholeNumber =
    typeof field == "number" && Number.isInteger(field) && field > 0;

  if (isPositiveWholeNumber == false) {
    throw new Error(`Chrome hold received ${key} as the wrong type.`);
  }

  return field;
}

function pickOptionalPort(
  fields: Record<string, unknown>,
  key: string,
): number | undefined {
  const field = fields[key];

  if (field == null) {
    return undefined;
  }

  const isPort = typeof field == "number" && isPortNumber(field);

  if (isPort == false) {
    throw new Error(`Chrome hold received ${key} outside 1 to 65535.`);
  }

  return field;
}

// The hold socket is private, but the hold still refuses a remote Chrome on its own.
function pickOptionalCdpUrl(
  fields: Record<string, unknown>,
): string | undefined {
  const cdpUrl = pickOptionalString(fields, "cdpUrl");

  if (cdpUrl == null) {
    return undefined;
  }

  const isCdpUrlLocal = isLoopbackCdpUrl(cdpUrl);

  if (isCdpUrlLocal == false) {
    throw new Error(
      "Chrome hold received a cdpUrl that is not on this computer.",
    );
  }

  return cdpUrl;
}
