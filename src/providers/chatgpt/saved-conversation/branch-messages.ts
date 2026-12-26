// Lists the messages on the shown branch of ChatGPT's saved copy, and answers
// the questions about one message: who wrote it, what it shows, is it over.

import { parseStringField } from "@/providers/chatgpt/message-fields.ts";

// A real chat stays far below this, so a longer chain means a broken copy.
const longestMessageChain = 100_000;

// The saved copy keeps every branch of every edit. The shown branch runs
// from current_node back through each parent, so it is read newest first.
export function listBranchMessages(
  conversationFields: Record<string, unknown>,
): object[] {
  const messageTree = conversationFields["mapping"];
  const currentNodeId = conversationFields["current_node"];
  const isTreeObject =
    typeof messageTree == "object" &&
    messageTree != null &&
    Array.isArray(messageTree) == false;

  if (isTreeObject == false || typeof currentNodeId != "string") {
    throw new Error("ChatGPT chat did not include messages.");
  }

  const seenNodeIds = new Set<string>();
  const newestFirst: object[] = [];
  let nodeId: string | undefined = currentNodeId;

  while (nodeId != null) {
    const isLoop = seenNodeIds.has(nodeId);

    if (isLoop) {
      throw new Error("ChatGPT chat messages loop back.");
    }

    const isChainTooLong = seenNodeIds.size >= longestMessageChain;

    if (isChainTooLong) {
      throw new Error("ChatGPT chat has too many messages.");
    }

    seenNodeIds.add(nodeId);

    const hasNode = Object.hasOwn(messageTree, nodeId);

    if (hasNode == false) {
      throw new Error("ChatGPT chat points to a missing message.");
    }

    const node: unknown = Reflect.get(messageTree, nodeId);

    if (typeof node != "object" || node == null) {
      throw new Error("ChatGPT chat has a message it could not read.");
    }

    const message: unknown = Reflect.get(node, "message");
    const hasMessage = typeof message == "object" && message != null;

    if (hasMessage) {
      newestFirst.push(message);
    }

    nodeId = parseStringField(Reflect.get(node, "parent"));
  }

  return newestFirst.reverse();
}

export function readRole(message: object): string | undefined {
  const author: unknown = Reflect.get(message, "author");

  if (typeof author != "object" || author == null) {
    return undefined;
  }

  return parseStringField(Reflect.get(author, "role"));
}

export function isHiddenMessage(message: object): boolean {
  const metadata: unknown = Reflect.get(message, "metadata");

  if (typeof metadata != "object" || metadata == null) {
    return false;
  }

  // biome-ignore lint/plugin: only a real true hides a message, not "1" or 1
  return Reflect.get(metadata, "is_visually_hidden_from_conversation") === true;
}

// Reads whether ChatGPT is still working on the answer from its newest message.
// end_turn is ChatGPT's own word on it; older chats and stopped replies leave it
// out, so then the kind of message decides.
export function isAnswerStillComing(newestMessage: object): boolean {
  const messageStatus = parseStringField(Reflect.get(newestMessage, "status"));
  const isBeingWritten = messageStatus == "in_progress";

  if (isBeingWritten) {
    return true;
  }

  const endTurn: unknown = Reflect.get(newestMessage, "end_turn");
  // biome-ignore lint/plugin: only a real boolean counts, not "true" or 1
  const hasEndedTurn = endTurn === true;

  if (hasEndedTurn) {
    return false;
  }

  // biome-ignore lint/plugin: only a real boolean counts, not "" or 0
  const hasPromisedMore = endTurn === false;

  if (hasPromisedMore) {
    return true;
  }

  return isStepBeforeAnswer(newestMessage);
}

// Tool calls, tool output, thinking, and commentary always come before the
// words ChatGPT shows, so an answer that ends on one of them is not over.
function isStepBeforeAnswer(message: object): boolean {
  const isToolOutput = readRole(message) == "tool";
  const recipient = parseStringField(Reflect.get(message, "recipient"));
  const isSentToTool = recipient != null && recipient != "all";
  const isCommentary =
    parseStringField(Reflect.get(message, "channel")) == "commentary";
  const wordingKind = readWordingKind(message);
  const isThinking =
    wordingKind == "thoughts" || wordingKind == "reasoning_recap";

  return isToolOutput || isSentToTool || isCommentary || isThinking;
}

// The words a message adds to the answer the page shows. A hidden message,
// a prompt, a tool message, and thinking add none.
export function readShownAnswerWords(message: object): string {
  const isShownWords =
    readRole(message) == "assistant" &&
    isHiddenMessage(message) == false &&
    isShownAnswerPart(message);

  if (isShownWords == false) {
    return "";
  }

  return readMessageWording(message);
}

// The answer is what ChatGPT says to the person. Messages sent to a tool,
// commentary between tool calls, and thinking are not part of it.
function isShownAnswerPart(message: object): boolean {
  const recipient = parseStringField(Reflect.get(message, "recipient"));
  const isSentToPerson = recipient == null || recipient == "all";
  const channel = parseStringField(Reflect.get(message, "channel"));
  const isCommentary = channel == "commentary";

  return isSentToPerson && isCommentary == false;
}

function readWordingKind(message: object): string | undefined {
  const messageWording: unknown = Reflect.get(message, "content");

  if (typeof messageWording != "object" || messageWording == null) {
    return undefined;
  }

  return parseStringField(Reflect.get(messageWording, "content_type"));
}

export function readMessageWording(message: object): string {
  const messageWording: unknown = Reflect.get(message, "content");

  if (typeof messageWording != "object" || messageWording == null) {
    return "";
  }

  const wordingKind = readWordingKind(message);
  const isWrittenWording =
    wordingKind == "text" || wordingKind == "multimodal_text";

  if (isWrittenWording == false) {
    return "";
  }

  const parts: unknown = Reflect.get(messageWording, "parts");

  if (Array.isArray(parts) == false) {
    return "";
  }

  const writtenParts: string[] = [];

  for (const part of parts) {
    if (typeof part != "string") {
      continue;
    }

    const isPartBlank = part.trim().length == 0;

    if (isPartBlank) {
      continue;
    }

    writtenParts.push(part);
  }

  return writtenParts.join("\n\n");
}
