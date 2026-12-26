// Sends a message into a project's chat and waits for the reply.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { attachDesignFiles } from "@/providers/design/composer.ts";
import { openConversation } from "@/providers/design/conversations.ts";
import {
  countChatMessages,
  findChat,
  getProjectDocument,
  listMessages,
} from "@/providers/design/document.ts";
import {
  assertProjectIdle,
  CHAT_COMPOSER,
  DESIGN_TURN_POLL_MILLISECONDS,
  openProjectPage,
  STOP_CONTROL,
  waitForDesignComposer,
} from "@/providers/design/page.ts";
import { DESIGN_LABEL } from "@/providers/design/service.ts";
import type {
  DesignSentMessage,
  DesignTurnRequest,
} from "@/providers/design/types.ts";

const CHAT_SEND = '[data-testid="chat-send-button"]';
export const DESIGN_TURN_WAIT_MILLISECONDS = 60_000;
const DESIGN_TURN_GRACE_MILLISECONDS = 600;

export async function sendMessage(
  page: ChromeTab,
  projectId: string,
  message: string,
  request?: DesignTurnRequest,
): Promise<DesignSentMessage> {
  await openProjectPage(page, projectId);

  const hasComposer = await waitForDesignComposer(page);

  if (hasComposer == false) {
    throw new Error(`${DESIGN_LABEL}: the project composer was not found.`);
  }

  const conversationId = request?.conversationId;

  if (conversationId != null && conversationId.length > 0) {
    await openConversation(page, projectId, conversationId);
  }

  await assertProjectIdle(page, projectId);
  await attachDesignFiles(page, request?.filePaths);

  const before = await getProjectDocument(page, projectId);
  const earlierCount = countChatMessages(
    before.documentFields,
    conversationId ?? null,
  );
  const didFill = await page.fill([CHAT_COMPOSER], message);

  if (didFill == false) {
    throw new Error(`${DESIGN_LABEL}: the project composer was not found.`);
  }

  const didSend = await page.clickFirst([CHAT_SEND]);

  if (didSend == false) {
    throw new Error(`${DESIGN_LABEL}: the send control was not found.`);
  }

  const sent: DesignSentMessage = { projectId, message };
  const waitMilliseconds = request?.waitMilliseconds ?? 0;

  if (waitMilliseconds <= 0) {
    return sent;
  }

  const replyCopy = await waitForDesignReply(
    page,
    projectId,
    conversationId ?? null,
    earlierCount,
    waitMilliseconds,
  );

  if (replyCopy != null) {
    sent.replyCopy = replyCopy;
  }

  return sent;
}

export async function waitForDesignReply(
  page: ChromeTab,
  projectId: string,
  conversationId: string | null,
  earlierCount: number,
  waitMilliseconds: number,
): Promise<string | null> {
  const startedAt = Date.now();
  let sawStop = false;

  while (Date.now() - startedAt < waitMilliseconds) {
    await setTimeout(DESIGN_TURN_POLL_MILLISECONDS);

    const stopCount = await page.count(STOP_CONTROL);

    if (stopCount > 0) {
      sawStop = true;
      continue;
    }

    const gracePassed =
      Date.now() - startedAt >= DESIGN_TURN_GRACE_MILLISECONDS;

    if (sawStop == false && gracePassed == false) {
      continue;
    }

    const loaded = await getProjectDocument(page, projectId);
    const messageCount = countChatMessages(
      loaded.documentFields,
      conversationId,
    );
    const hasNewMessage = messageCount > earlierCount;

    if (hasNewMessage == false) {
      continue;
    }

    return getLatestAssistantCopy(loaded.documentFields, conversationId);
  }

  throw new Error(`${DESIGN_LABEL}: the reply did not finish.`);
}

function getLatestAssistantCopy(
  documentFields: Record<string, unknown>,
  conversationId: string | null,
): string | null {
  const chatFields = findChat(documentFields, conversationId);

  if (chatFields == null) {
    return null;
  }

  const messages = listMessages(chatFields);
  let index = messages.length - 1;

  while (index >= 0) {
    const message = messages[index];

    index -= 1;

    if (message == null) {
      continue;
    }

    if (message.role != "assistant") {
      continue;
    }

    return message.messageCopy;
  }

  return null;
}
