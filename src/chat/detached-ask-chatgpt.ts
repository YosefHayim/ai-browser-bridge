// Sends a ChatGPT prompt and returns as soon as ChatGPT has saved it, without
// waiting for the reply. bridge wait reads the reply later from the saved copy.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { isNavigationError } from "@/browser/playwright-tab.ts";
import { getChatGpt, tryGetChatGpt } from "@/providers/chatgpt/chatgpt-api.ts";
import { isExactConversationId } from "@/providers/chatgpt/chatgpt-conversations.ts";
import { getConversationApiPath } from "@/providers/chatgpt/conversation-http.ts";
import { refuseFailedReply } from "@/providers/chatgpt/failed-reply.ts";
import { parseMessageFields } from "@/providers/chatgpt/message-fields.ts";
import { listVisiblePromptIds } from "@/providers/chatgpt/saved-conversation.ts";
import {
  type AskTarget,
  type ChatAsk,
  type ChatAskSetup,
  openReadyAskTab,
  requirePromptOnPage,
} from "./ask-chatgpt.ts";
import { pickConversationIdFromUrl } from "./remembered-conversation.ts";

// How long the send waits for ChatGPT to name and save the new chat.
const savedPromptWaitMilliseconds = 30_000;

export interface DetachedAsk {
  conversation: string;
  url: string;
}

export async function sendDetachedChatGptPrompt(
  askServices: ChatAskSetup,
  askRequest: ChatAsk,
  target: AskTarget | undefined,
): Promise<DetachedAsk> {
  const readyTab = await openReadyAskTab(askServices, askRequest, target, true);
  const page = readyTab.page;
  let promptIdsBefore: string[] = [];

  if (readyTab.conversationId != null) {
    promptIdsBefore = await listSavedPromptIds(page, readyTab.conversationId);
  }

  await askServices.provider.sendPrompt(page, askRequest.prompt);

  const conversationId = await waitForConversationId(page);

  await requirePromptOnPage(askServices.provider, page, askRequest.prompt);
  await refuseFailedReply(page);
  await waitForSavedPrompt(page, conversationId, promptIdsBefore);

  return { conversation: conversationId, url: page.url() };
}

// The prompts ChatGPT saved before this send, so the new one can be told apart.
// A chat with no saved copy yet has none.
async function listSavedPromptIds(
  page: ChromeTab,
  conversationId: string,
): Promise<string[]> {
  const conversationHttp = await getChatGpt(
    page,
    getConversationApiPath(conversationId),
  );
  const isNotSavedYet = conversationHttp.status == 404;

  if (isNotSavedYet) return [];

  const isSuccess =
    conversationHttp.status >= 200 && conversationHttp.status < 300;

  if (isSuccess == false) {
    throw new Error(
      `ChatGPT could not read this chat (HTTP ${conversationHttp.status}). Nothing was sent.`,
    );
  }

  return listVisiblePromptIds(
    parseMessageFields(conversationHttp.bodyText, "ChatGPT chat"),
  );
}

// A new chat gets its id in the address only after ChatGPT takes the prompt.
async function waitForConversationId(page: ChromeTab): Promise<string> {
  const deadline = Date.now() + savedPromptWaitMilliseconds;

  while (Date.now() < deadline) {
    const conversationId = pickConversationIdFromUrl(page.url());

    if (conversationId != null) return conversationId;

    await setTimeout(500);
  }

  throw new Error(
    "Sent the prompt, but ChatGPT did not open a conversation for it. Check the ChatGPT tab.",
  );
}

// The saved copy is what bridge wait reads, so the send counts only once a
// prompt id that was not there before shows up in it.
async function waitForSavedPrompt(
  page: ChromeTab,
  conversationId: string,
  promptIdsBefore: readonly string[],
): Promise<void> {
  const deadline = Date.now() + savedPromptWaitMilliseconds;

  while (Date.now() < deadline) {
    const hasSavedPrompt = await hasNewSavedPrompt(
      page,
      conversationId,
      promptIdsBefore,
    );

    if (hasSavedPrompt) return;

    await setTimeout(1_000);
  }

  throw new Error(
    `Sent the prompt to ${page.url()}, but ChatGPT has not saved it yet. Run "bridge wait ${conversationId}" to check.`,
  );
}

async function hasNewSavedPrompt(
  page: ChromeTab,
  conversationId: string,
  promptIdsBefore: readonly string[],
): Promise<boolean> {
  try {
    const attempt = await tryGetChatGpt(
      page,
      getConversationApiPath(conversationId),
    );

    if (attempt.kind != "answered") return false;

    const isSuccess = attempt.http.status >= 200 && attempt.http.status < 300;

    if (isSuccess == false) return false;

    const promptIds = listVisiblePromptIds(
      parseMessageFields(attempt.http.bodyText, "ChatGPT chat"),
    );

    return promptIds.some(function isPromptNew(promptId) {
      return promptIdsBefore.includes(promptId) == false;
    });
  } catch (error: unknown) {
    // ChatGPT can move the tab to the new chat's address while the call runs.
    if (isNavigationError(error)) return false;

    throw error;
  }
}

// Reads what the hold sent back for a detached ask. Anything else stops the
// command, so a broken reply is never printed as a conversation id.
export function pickDetachedAsk(heldMessage: unknown): DetachedAsk {
  const unreadableAsk = new Error(
    "Chrome hold sent a detached ask it could not read.",
  );

  if (typeof heldMessage != "object" || heldMessage == null) {
    throw unreadableAsk;
  }

  const conversation: unknown = Reflect.get(heldMessage, "conversation");
  const url: unknown = Reflect.get(heldMessage, "url");
  const hasConversationId =
    typeof conversation == "string" && isExactConversationId(conversation);
  const hasUrl = typeof url == "string" && URL.canParse(url);

  if (hasConversationId == false || hasUrl == false) throw unreadableAsk;

  return { conversation, url };
}
