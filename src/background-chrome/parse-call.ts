// Reads the line a command sent to the background Chrome process, and turns it
// into the exact call to run.

import type {
  BackgroundChromeCall,
  ChatDeskCall,
  ChromeAddress,
  ConversationsCall,
  ReplyStatusCall,
  RetryCall,
  ThreadCall,
} from "@/background-chrome/call.ts";
import { pickDotQueueAction } from "@/background-chrome/dot/call.ts";
import { parseAskRequest } from "@/background-chrome/parse-ask.ts";
import {
  pickFields,
  pickFilePaths,
  pickOptionalCdpUrl,
  pickOptionalNumber,
  pickOptionalPort,
  pickOptionalString,
  pickOptionalWholeNumber,
} from "@/background-chrome/read-fields.ts";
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
} from "@/providers/chatgpt/projects/action.ts";
import {
  type DesignActionExtras,
  pickDesignAction,
} from "@/providers/design/design-action.ts";
import { pickFlowAction } from "@/providers/flow/parse-action.ts";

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

  const callFields = pickFields(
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
    return {
      kind: "dot",
      address,
      dot: pickDotQueueAction(callFields["dot"]),
    };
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

  throw new Error("Background Chrome process received an unknown request.");
}

function parseChromeAddress(unparsedAddress: unknown): ChromeAddress {
  if (unparsedAddress == null) {
    return {};
  }

  const addressFields = pickFields(
    unparsedAddress,
    "Background Chrome process received an empty address.",
  );
  const address: ChromeAddress = {};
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

// Retry clicks on a page, so it reaches only a tab that shows this exact id.
function pickRetryCall(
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
  const replyTimeoutMs = pickOptionalWholeNumber(fields, "replyTimeoutMs");

  if (replyTimeoutMs != null) {
    retryCall.replyTimeoutMs = replyTimeoutMs;
  }

  return retryCall;
}

// Wait reads only saved chats, so an id the page made up before saving is refused.
function pickReplyStatusCall(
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

function pickConversationsCall(
  address: ChromeAddress,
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
  address: ChromeAddress,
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

function pickWordList(fields: Record<string, unknown>, key: string): string[] {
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

function pickProjectAction(unparsedAction: unknown): ProjectAction {
  const actionFields = pickFields(
    unparsedAction,
    "Background Chrome process received a project action it could not read.",
  );
  const actionName = pickProjectActionName(actionFields["name"]);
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

function pickProjectActionName(unparsedName: unknown): ProjectAction["name"] {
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
