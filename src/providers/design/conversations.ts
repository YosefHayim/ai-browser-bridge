// Starts, opens, reads and renames the chats of a Design project.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  findChat,
  findClosedChat,
  findNewConversationId,
  getProjectDocument,
  isOpenChat,
  listConversationIds,
  listConversations,
  listMessages,
  pickActiveChatId,
  pickConversation,
  saveDesignDocument,
} from "@/providers/design/document.ts";
import {
  assertProjectIdle,
  DESIGN_COMPOSER_POLL_MILLISECONDS,
  DESIGN_COMPOSER_WAIT_MILLISECONDS,
  openProjectPage,
  reloadOpenProject,
  waitForDesignComposer,
} from "@/providers/design/page.ts";
import {
  DESIGN_LABEL,
  isPlainObject,
  pickStringField,
} from "@/providers/design/service.ts";
import type {
  DesignConversationRead,
  DesignMessage,
} from "@/providers/design/types.ts";

const CHAT_HISTORY = '[data-testid="nav-chat-history"]';
const MESSAGE_LIMIT = 20;

export async function startConversation(
  page: ChromeTab,
  projectId: string,
): Promise<string> {
  await openProjectPage(page, projectId);

  const hasComposer = await waitForDesignComposer(page);

  if (hasComposer == false) {
    throw new Error(`${DESIGN_LABEL}: the project composer was not found.`);
  }

  await assertProjectIdle(page, projectId);

  const before = await getProjectDocument(page, projectId);
  const knownIds = listConversationIds(before.documentFields);
  const openedHistory = await page.clickFirst([CHAT_HISTORY]);

  if (openedHistory == false) {
    throw new Error(`${DESIGN_LABEL}: the conversation list was not found.`);
  }

  const started = await page.clickText("New chat");

  if (started == false) {
    throw new Error(`${DESIGN_LABEL}: New chat was not found.`);
  }

  const deadline = Date.now() + DESIGN_COMPOSER_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    await setTimeout(DESIGN_COMPOSER_POLL_MILLISECONDS);

    const loaded = await getProjectDocument(page, projectId);
    const createdId = findNewConversationId(loaded.documentFields, knownIds);

    if (createdId != null) {
      return createdId;
    }
  }

  throw new Error(
    `${DESIGN_LABEL}: the new conversation in ${projectId} was not saved in time.`,
  );
}

export async function openConversation(
  page: ChromeTab,
  projectId: string,
  conversationId: string,
): Promise<void> {
  await assertProjectIdle(page, projectId);

  const loaded = await getProjectDocument(page, projectId);
  const didChange = activateChat(
    loaded.documentFields,
    projectId,
    conversationId,
  );

  if (didChange == false) {
    return;
  }

  await saveDesignDocument(page, projectId, loaded);
  await reloadOpenProject(page, projectId);
}

export async function getConversation(
  page: ChromeTab,
  projectId: string,
  conversationId?: string,
): Promise<DesignConversationRead> {
  let requestedConversationId: string | null = null;

  if (conversationId != null && conversationId.length > 0) {
    requestedConversationId = conversationId;
  }

  const loaded = await getProjectDocument(page, projectId);
  const conversations = listConversations(loaded.documentFields);
  const chatFields = findChat(loaded.documentFields, requestedConversationId);

  if (chatFields == null) {
    throw new Error(
      `${DESIGN_LABEL} project ${projectId} has no such conversation.`,
    );
  }

  const conversation = pickConversation(
    chatFields,
    pickActiveChatId(loaded.documentFields),
    isOpenChat(loaded.documentFields, pickStringField(chatFields["id"])),
  );

  if (conversation == null) {
    throw new Error(
      `${DESIGN_LABEL} project ${projectId} has no such conversation.`,
    );
  }

  return {
    projectId,
    conversations,
    conversation,
    messages: listLastMessages(listMessages(chatFields), MESSAGE_LIMIT),
  };
}

export async function renameConversation(
  page: ChromeTab,
  projectId: string,
  conversationId: string,
  nextTitle: string,
): Promise<void> {
  await assertProjectIdle(page, projectId);

  const loaded = await getProjectDocument(page, projectId);

  if (loaded.encodedDocument == null) {
    throw new Error(
      `${DESIGN_LABEL} project ${projectId} has no conversations yet.`,
    );
  }

  renameChat(loaded.documentFields, projectId, conversationId, nextTitle);
  await saveDesignDocument(page, projectId, loaded);
  await reloadOpenProject(page, projectId);
}

function listLastMessages(
  messages: readonly DesignMessage[],
  limit: number,
): DesignMessage[] {
  if (messages.length <= limit) {
    return [...messages];
  }

  return messages.slice(messages.length - limit);
}

function activateChat(
  documentFields: Record<string, unknown>,
  projectId: string,
  conversationId: string,
): boolean {
  const activeChatId = pickActiveChatId(documentFields);
  const isAlreadyOpen =
    activeChatId == conversationId &&
    isOpenChat(documentFields, conversationId);

  if (isAlreadyOpen) {
    return false;
  }

  let openChatFields = documentFields["viewState"];

  if (isPlainObject(openChatFields) == false) {
    openChatFields = {};
    documentFields["viewState"] = openChatFields;
  }

  if (isPlainObject(openChatFields)) {
    openChatFields["activeChatId"] = conversationId;
  }

  const chats = documentFields["chats"];

  if (isPlainObject(chats) && isPlainObject(chats[conversationId])) {
    return true;
  }

  const closedChat = findClosedChat(documentFields, conversationId);

  if (closedChat == null) {
    throw new Error(
      `${DESIGN_LABEL} project ${projectId} has no conversation ${conversationId}.`,
    );
  }

  if (isPlainObject(chats)) {
    chats[conversationId] = closedChat;
  } else {
    documentFields["chats"] = { [conversationId]: closedChat };
  }

  const closedChats = documentFields["closedChats"];

  if (Array.isArray(closedChats) == false) {
    return true;
  }

  const stillClosed: unknown[] = [];

  for (const closed of closedChats) {
    if (isPlainObject(closed) == false) {
      stillClosed.push(closed);
      continue;
    }

    if (pickStringField(closed["id"]) == conversationId) {
      continue;
    }

    stillClosed.push(closed);
  }

  documentFields["closedChats"] = stillClosed;

  return true;
}

function renameChat(
  documentFields: Record<string, unknown>,
  projectId: string,
  conversationId: string,
  nextTitle: string,
): void {
  const chats = documentFields["chats"];

  if (isPlainObject(chats)) {
    const openChat = chats[conversationId];

    if (isPlainObject(openChat)) {
      openChat["title"] = nextTitle;
      openChat["titleIsGenerated"] = false;
      return;
    }
  }

  const closedChat = findClosedChat(documentFields, conversationId);

  if (closedChat != null) {
    closedChat["title"] = nextTitle;
    closedChat["titleIsGenerated"] = false;
    return;
  }

  throw new Error(
    `${DESIGN_LABEL} project ${projectId} has no conversation ${conversationId}.`,
  );
}
