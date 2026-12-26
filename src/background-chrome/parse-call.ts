// Reads the line a command sent to the background Chrome process, and turns it
// into the exact call to run.

import type {
  BackgroundChromeCall,
  ChatActionCall,
  ChromeAddress,
  ConversationsCall,
  ReplyStatusCall,
  RetryCall,
  ThreadCall,
} from "@/background-chrome/call.ts";
import { parseDotQueueAction } from "@/background-chrome/dot/call.ts";
import { parseAskRequest } from "@/background-chrome/parse-ask.ts";
import {
  readFilePaths,
  readOptionalCdpUrl,
  readOptionalPort,
  readOptionalString,
  readOptionalWholeNumber,
  requireFields,
} from "@/background-chrome/read-fields.ts";
import { parseChatAction } from "@/providers/chatgpt/chat-actions.ts";
import {
  isExactConversationId,
  unsavedConversationPrefix,
} from "@/providers/chatgpt/chatgpt-conversations.ts";
import {
  DEFAULT_CHAT_SCROLLS,
  type MoveChatsAction,
  type ProjectAction,
  type ProjectEdit,
} from "@/providers/chatgpt/projects/action.ts";
import type { DesignTurn } from "@/providers/design/action.ts";
import { parseDesignAction } from "@/providers/design/parse-action.ts";
import { parseFlowAction } from "@/providers/flow/parse-action.ts";

export function parseBackgroundChromeCall(
  callLine: string,
): BackgroundChromeCall {
  let parsed: unknown;

  try {
    parsed = JSON.parse(callLine);
  } catch {
    throw new Error(
      "Background Chrome process received a request it could not read.",
    );
  }

  const callFields = requireFields(
    parsed,
    "Background Chrome process received an empty request.",
  );
  const callKind = callFields["kind"];
  const address = parseChromeAddress(callFields["address"]);

  if (callKind == null || callKind == "ask") {
    let askMessage: unknown = callFields;

    if (callKind == "ask") {
      askMessage = callFields["ask"];
    }

    return {
      kind: "ask",
      address,
      ask: parseAskRequest(JSON.stringify(askMessage)),
    };
  }

  if (callKind == "conversations") {
    return parseConversationsCall(address, callFields);
  }

  if (callKind == "thread") {
    return parseThreadCall(address, callFields);
  }

  if (callKind == "retry") {
    return parseRetryCall(address, callFields);
  }

  if (callKind == "reply-status") {
    return parseReplyStatusCall(address, callFields);
  }

  if (callKind == "projects") {
    return {
      kind: "projects",
      address,
      action: parseProjectAction(callFields["action"]),
    };
  }

  if (callKind == "dot") {
    return {
      kind: "dot",
      address,
      dot: parseDotQueueAction(callFields["dot"]),
    };
  }

  if (callKind == "desk") {
    const chatActionCall: ChatActionCall = {
      kind: "desk",
      address,
      deskAction: parseChatAction(parseWordList(callFields, "deskWords")),
    };
    const connectorUrl = readOptionalString(callFields, "connectorUrl");

    if (connectorUrl != null) {
      chatActionCall.connectorUrl = connectorUrl;
    }

    return chatActionCall;
  }

  if (callKind == "flow") {
    return {
      kind: "flow",
      address,
      flowAction: parseFlowAction(
        parseWordList(callFields, "flowWords"),
        readFilePaths(callFields),
        readOptionalString(callFields, "flowDirectory"),
      ),
    };
  }

  if (callKind == "design") {
    return {
      kind: "design",
      address,
      designAction: parseDesignAction(
        parseWordList(callFields, "designWords"),
        parseDesignTurn(callFields),
      ),
    };
  }

  throw new Error("Background Chrome process received an unknown request.");
}

function parseChromeAddress(unparsedAddress: unknown): ChromeAddress {
  if (unparsedAddress == null) {
    return {};
  }

  const addressFields = requireFields(
    unparsedAddress,
    "Background Chrome process received an empty address.",
  );
  const address: ChromeAddress = {};
  const cdpUrl = readOptionalCdpUrl(addressFields);
  const debugPort = readOptionalPort(addressFields, "debugPort");
  const provider = readOptionalString(addressFields, "provider");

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

// Retry clicks on a page, so it reaches only a tab that shows this exact id.
function parseRetryCall(
  address: ChromeAddress,
  fields: Record<string, unknown>,
): RetryCall {
  const conversationId = fields["query"];
  const isConversationId =
    typeof conversationId == "string" && isExactConversationId(conversationId);

  if (isConversationId == false) {
    throw new Error(
      "Background Chrome process received a retry without a conversation id.",
    );
  }

  const retryCall: RetryCall = { kind: "retry", address, conversationId };
  const replyTimeoutMs = readOptionalWholeNumber(fields, "replyTimeoutMs");

  if (replyTimeoutMs != null) {
    retryCall.replyTimeoutMs = replyTimeoutMs;
  }

  return retryCall;
}

// Wait reads only saved chats, so an id the page made up before saving is refused.
function parseReplyStatusCall(
  address: ChromeAddress,
  fields: Record<string, unknown>,
): ReplyStatusCall {
  const conversationId = fields["query"];
  const isSavedConversationId =
    typeof conversationId == "string" &&
    isExactConversationId(conversationId) &&
    conversationId.startsWith(unsavedConversationPrefix) == false;

  if (isSavedConversationId == false) {
    throw new Error(
      "Background Chrome process received a wait without a conversation id.",
    );
  }

  return { kind: "reply-status", address, conversationId };
}

function parseConversationsCall(
  address: ChromeAddress,
  fields: Record<string, unknown>,
): ConversationsCall {
  const conversationsCall: ConversationsCall = {
    kind: "conversations",
    address,
  };
  const query = readOptionalString(fields, "query");

  if (query != null) {
    conversationsCall.query = query;
  }

  return conversationsCall;
}

function parseThreadCall(
  address: ChromeAddress,
  fields: Record<string, unknown>,
): ThreadCall {
  const threadCall: ThreadCall = { kind: "thread", address };
  const query = readOptionalString(fields, "query");

  if (query != null) {
    threadCall.query = query;
  }

  // biome-ignore lint/plugin: only a real true asks for the saved copy, not "1" or 1
  if (fields["readsSavedCopy"] === true) {
    threadCall.readsSavedCopy = true;
  }

  return threadCall;
}

function parseWordList(fields: Record<string, unknown>, key: string): string[] {
  const listedWords = fields[key];

  if (Array.isArray(listedWords) == false) {
    throw new Error(
      "Background Chrome process received a request it could not read.",
    );
  }

  const words: string[] = [];

  for (const word of listedWords) {
    if (typeof word != "string") {
      throw new Error(
        "Background Chrome process received a request it could not read.",
      );
    }

    words.push(word);
  }

  return words;
}

function parseDesignTurn(fields: Record<string, unknown>): DesignTurn {
  const turn: DesignTurn = {};
  const model = readOptionalString(fields, "designModel");
  const reasoning = readOptionalString(fields, "designReasoning");
  const filePaths = readFilePaths(fields);
  const replyTimeoutMs = readOptionalWholeNumber(fields, "replyTimeoutMs");

  if (model != null) {
    turn.model = model;
  }

  if (reasoning != null) {
    turn.reasoning = reasoning;
  }

  if (filePaths != null) {
    turn.filePaths = filePaths;
  }

  if (replyTimeoutMs != null) {
    turn.replyTimeoutMs = replyTimeoutMs;
  }

  return turn;
}

function parseProjectAction(unparsedAction: unknown): ProjectAction {
  const actionFields = requireFields(
    unparsedAction,
    "Background Chrome process received a project action it could not read.",
  );
  const actionName = parseProjectActionName(actionFields["name"]);
  const dryRun = actionFields["dryRun"] == true;

  if (actionName == "file") {
    const moveChatsAction: MoveChatsAction = {
      name: actionName,
      dryRun,
      scrolls: parseScrolls(actionFields["scrolls"]),
    };
    const title = readOptionalString(actionFields, "title");

    if (title != null) {
      moveChatsAction.title = title;
    }

    return moveChatsAction;
  }

  const action: ProjectEdit = { name: actionName, dryRun };
  const project = readOptionalString(actionFields, "project");
  const nextName = readOptionalString(actionFields, "nextName");

  if (project != null) {
    action.project = project;
  }

  if (nextName != null) {
    action.nextName = nextName;
  }

  return action;
}

function parseScrolls(unparsedScrolls: unknown): number {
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

function parseProjectActionName(unparsedName: unknown): ProjectAction["name"] {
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

  throw new Error(
    "Background Chrome process received an unknown project action.",
  );
}
