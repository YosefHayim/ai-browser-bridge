// Loads and saves a project's saved document and reads the chats inside it.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  BASE64_ENCODING,
  DESIGN_LABEL,
  isPlainObject,
  pickStringField,
  postDesign,
} from "@/providers/design/service.ts";
import type {
  DesignConversation,
  DesignMessage,
} from "@/providers/design/types.ts";

interface DesignDocumentLoad {
  documentFields: Record<string, unknown>;
  version: string | null;
  encodedDocument: string | null;
}

export function pickActiveChatId(
  documentFields: Record<string, unknown>,
): string | null {
  const activeChatFields = documentFields["viewState"];

  if (isPlainObject(activeChatFields) == false) {
    return null;
  }

  return pickStringField(activeChatFields["activeChatId"]);
}

export function isOpenChat(
  documentFields: Record<string, unknown>,
  chatId: string | null,
): boolean {
  if (chatId == null) {
    return false;
  }

  const chats = documentFields["chats"];

  if (isPlainObject(chats) == false) {
    return false;
  }

  return isPlainObject(chats[chatId]);
}

export function listMessages(
  chatFields: Record<string, unknown>,
): DesignMessage[] {
  const messages = chatFields["messages"];
  const listed: DesignMessage[] = [];

  if (Array.isArray(messages) == false) {
    return listed;
  }

  for (const messageFields of messages) {
    if (isPlainObject(messageFields) == false) {
      continue;
    }

    const role = pickStringField(messageFields["role"]);

    if (role == null) {
      continue;
    }

    listed.push({
      id: pickStringField(messageFields["id"]),
      role,
      kind: pickStringField(messageFields["kind"]),
      messageCopy: pickStringField(messageFields["content"]),
      sentAt: pickStringField(messageFields["timestamp"]),
    });
  }

  return listed;
}

export function pickConversation(
  chatFields: Record<string, unknown>,
  activeChatId: string | null,
  open: boolean,
): DesignConversation | null {
  const id = pickStringField(chatFields["id"]);

  if (id == null || id.length == 0) {
    return null;
  }

  const titleWords = pickStringField(chatFields["title"]);
  let title = "Chat";

  if (titleWords != null && titleWords.length > 0) {
    title = titleWords;
  }

  const messageList = chatFields["messages"];
  let messageCount = 0;

  if (Array.isArray(messageList)) {
    messageCount = messageList.length;
  }

  return {
    id,
    title,
    messageCount,
    marks: {
      lastOpened: pickStringField(chatFields["lastOpened"]),
      active: id == activeChatId,
      open,
    },
  };
}

export function listConversations(
  documentFields: Record<string, unknown>,
): DesignConversation[] {
  const activeChatId = pickActiveChatId(documentFields);
  const conversations: DesignConversation[] = [];
  const chats = documentFields["chats"];

  if (isPlainObject(chats)) {
    for (const chatFields of Object.values(chats)) {
      if (isPlainObject(chatFields) == false) {
        continue;
      }

      const conversation = pickConversation(chatFields, activeChatId, true);

      if (conversation != null) {
        conversations.push(conversation);
      }
    }
  }

  const closedChats = documentFields["closedChats"];

  if (Array.isArray(closedChats) == false) {
    return conversations;
  }

  for (const closedChat of closedChats) {
    if (isPlainObject(closedChat) == false) {
      continue;
    }

    const conversation = pickConversation(closedChat, activeChatId, false);

    if (conversation != null) {
      conversations.push(conversation);
    }
  }

  return conversations;
}

export function findClosedChat(
  documentFields: Record<string, unknown>,
  conversationId: string,
): Record<string, unknown> | null {
  const closedChats = documentFields["closedChats"];

  if (Array.isArray(closedChats) == false) {
    return null;
  }

  for (const closedChat of closedChats) {
    if (isPlainObject(closedChat) == false) {
      continue;
    }

    if (pickStringField(closedChat["id"]) == conversationId) {
      return closedChat;
    }
  }

  return null;
}

export function findChat(
  documentFields: Record<string, unknown>,
  conversationId: string | null,
): Record<string, unknown> | null {
  const chats = documentFields["chats"];
  let chatId = conversationId;

  if (chatId == null) {
    chatId = pickActiveChatId(documentFields);
  }

  if (chatId == null) {
    if (isPlainObject(chats) == false) {
      return null;
    }

    let lastChat: Record<string, unknown> | null = null;

    for (const chatFields of Object.values(chats)) {
      if (isPlainObject(chatFields)) {
        lastChat = chatFields;
      }
    }

    return lastChat;
  }

  if (isPlainObject(chats)) {
    const openChat = chats[chatId];

    if (isPlainObject(openChat)) {
      return openChat;
    }
  }

  return findClosedChat(documentFields, chatId);
}

function parseProjectDocument(
  encodedDocument: string,
): Record<string, unknown> {
  const decodedDocument = Buffer.from(
    encodedDocument,
    BASE64_ENCODING,
  ).toString("utf8");
  let parsed: unknown;

  try {
    parsed = JSON.parse(decodedDocument);
  } catch (error) {
    const isSyntaxError = error instanceof SyntaxError;

    if (isSyntaxError == false) {
      throw error;
    }

    throw new Error(`${DESIGN_LABEL} project document was not JSON.`);
  }

  if (isPlainObject(parsed) == false) {
    throw new Error(`${DESIGN_LABEL} project document was not an object.`);
  }

  return parsed;
}

export async function getProjectDocument(
  page: ChromeTab,
  projectId: string,
): Promise<DesignDocumentLoad> {
  const reply = await postDesign(page, "GetProjectData", { projectId });
  const encodedDocument = pickStringField(reply["data"]);
  const version = pickStringField(reply["version"]);

  if (encodedDocument == null || encodedDocument.length == 0) {
    return {
      documentFields: { chats: {}, closedChats: [] },
      version,
      encodedDocument: null,
    };
  }

  return {
    documentFields: parseProjectDocument(encodedDocument),
    version,
    encodedDocument,
  };
}

export async function saveDesignDocument(
  page: ChromeTab,
  projectId: string,
  loaded: DesignDocumentLoad,
): Promise<void> {
  const serialized = JSON.stringify(loaded.documentFields);
  const encodedEdited = Buffer.from(serialized, "utf8").toString(
    BASE64_ENCODING,
  );
  const updateFields: Record<string, unknown> = {
    projectId,
    // UpdateProjectData names the document field data.
    data: encodedEdited,
  };

  if (loaded.version != null) {
    updateFields["expectedVersion"] = loaded.version;
  }

  await postDesign(page, "UpdateProjectData", updateFields);
}

export function listConversationIds(
  documentFields: Record<string, unknown>,
): string[] {
  const knownIds: string[] = [];
  const chats = documentFields["chats"];

  if (isPlainObject(chats)) {
    for (const chatId of Object.keys(chats)) {
      knownIds.push(chatId);
    }
  }

  const closedChats = documentFields["closedChats"];

  if (Array.isArray(closedChats) == false) {
    return knownIds;
  }

  for (const closedChat of closedChats) {
    if (isPlainObject(closedChat) == false) {
      continue;
    }

    const chatId = pickStringField(closedChat["id"]);

    if (chatId != null && chatId.length > 0) {
      knownIds.push(chatId);
    }
  }

  return knownIds;
}

export function findNewConversationId(
  documentFields: Record<string, unknown>,
  knownIds: readonly string[],
): string | null {
  const chats = documentFields["chats"];

  if (isPlainObject(chats) == false) {
    return null;
  }

  for (const chatId of Object.keys(chats)) {
    if (knownIds.includes(chatId)) {
      continue;
    }

    return chatId;
  }

  return null;
}

export function countChatMessages(
  documentFields: Record<string, unknown>,
  conversationId: string | null,
): number {
  const chatFields = findChat(documentFields, conversationId);

  if (chatFields == null) {
    return 0;
  }

  const messages = chatFields["messages"];

  if (Array.isArray(messages) == false) {
    return 0;
  }

  return messages.length;
}
