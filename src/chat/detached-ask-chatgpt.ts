// Sends a ChatGPT prompt and returns as soon as ChatGPT has saved it, without
// waiting for the reply. bridge wait reads the reply later from the saved copy.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { isNavigationError } from "@/browser/playwright-tab.ts";
import { getErrorReason } from "@/common/error-reason.ts";
import {
  type ChatGptAttempt,
  getChatGpt,
  getHttpKind,
  tryGetChatGpt,
} from "@/providers/chatgpt/chatgpt-api.ts";
import { isExactConversationId } from "@/providers/chatgpt/chatgpt-conversations.ts";
import { getConversationApiPath } from "@/providers/chatgpt/conversation-http.ts";
import { refuseFailedReply } from "@/providers/chatgpt/failed-reply.ts";
import { parseMessageFields } from "@/providers/chatgpt/message-fields.ts";
import { getReplyStatusForFailedHttp } from "@/providers/chatgpt/reply-status.ts";
import { listVisiblePromptIds } from "@/providers/chatgpt/saved-conversation/find-by-prompt.ts";
import {
  type AskTarget,
  type ChatAsk,
  type ChatAskSetup,
  openReadyAskTab,
  waitForConversationId,
} from "./ask-chatgpt.ts";
import { requirePromptOnPage } from "./shown-prompt.ts";

// How long the send waits for ChatGPT to name and save the new chat.
const savedPromptWaitMilliseconds = 60_000;
// Checks of the saved copy start this far apart. While ChatGPT rate-limits
// them, the pause doubles up to the longest one, so the checks do not keep
// the limit going.
const firstSavedCheckPauseMilliseconds = 1_000;
const longestSavedCheckPauseMilliseconds = 8_000;

// What one check of the saved copy found.
export type SavedPromptCheck = "saved" | "not-saved" | "rate-limited";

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

  if (isNotSavedYet) {
    return [];
  }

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

// The saved copy is what bridge wait reads, so the send counts only once a
// prompt id that was not there before shows up in it.
export async function waitForSavedPrompt(
  page: ChromeTab,
  conversationId: string,
  promptIdsBefore: readonly string[],
): Promise<void> {
  const deadline = Date.now() + savedPromptWaitMilliseconds;
  let pauseMilliseconds = firstSavedCheckPauseMilliseconds;
  let lastCheck: SavedPromptCheck = "not-saved";

  while (Date.now() < deadline) {
    try {
      lastCheck = await checkSavedPrompt(page, conversationId, promptIdsBefore);
    } catch (error: unknown) {
      // The prompt is already out, so the message says so and how to read the reply.
      throw new Error(
        `Sent the prompt to ${page.url()}, but could not check that ChatGPT saved it: ${getErrorReason(error)}\nRun "bridge wait ${conversationId}" to check.`,
        { cause: error },
      );
    }

    const isSaved = lastCheck == "saved";

    if (isSaved) {
      return;
    }

    pauseMilliseconds = chooseSavedCheckPause(lastCheck, pauseMilliseconds);

    await setTimeout(pauseMilliseconds);
  }

  const isRateLimited = lastCheck == "rate-limited";

  if (isRateLimited) {
    throw new Error(
      `Sent the prompt to ${page.url()}, but ChatGPT rate-limited reading the chat (HTTP 429), so the save could not be checked. Run "bridge wait ${conversationId}" to check.`,
    );
  }

  throw new Error(
    `Sent the prompt to ${page.url()}, but ChatGPT has not saved it yet. Run "bridge wait ${conversationId}" to check.`,
  );
}

// The pause before the next check of the saved copy.
export function chooseSavedCheckPause(
  lastCheck: SavedPromptCheck,
  previousPauseMilliseconds: number,
): number {
  const isRateLimited = lastCheck == "rate-limited";

  if (isRateLimited == false) {
    return firstSavedCheckPauseMilliseconds;
  }

  return Math.min(
    previousPauseMilliseconds * 2,
    longestSavedCheckPauseMilliseconds,
  );
}

async function checkSavedPrompt(
  page: ChromeTab,
  conversationId: string,
  promptIdsBefore: readonly string[],
): Promise<SavedPromptCheck> {
  let attempt: ChatGptAttempt;

  try {
    attempt = await tryGetChatGpt(page, getConversationApiPath(conversationId));
  } catch (error: unknown) {
    // ChatGPT can move the tab to the new chat's address while the call runs.
    if (isNavigationError(error)) {
      return "not-saved";
    }

    throw error;
  }

  switch (attempt.kind) {
    case "unreachable":
      return "not-saved";
    case "signed-out":
      throw new Error("ChatGPT is signed out in Chrome.");
    case "session-failed":
      return requireRetryableCheck(
        attempt.sessionStatus,
        "ChatGPT's sign-in check",
      );
    case "answered":
      break;
  }

  // ChatGPT saves a new chat a moment after the prompt is sent.
  const isNotSavedYet = attempt.http.status == 404;

  if (isNotSavedYet) {
    return "not-saved";
  }

  const isSuccess = getHttpKind(attempt.http.status) == "ok";

  if (isSuccess == false) {
    return requireRetryableCheck(
      attempt.http.status,
      "ChatGPT's copy of the chat",
    );
  }

  const promptIds = listVisiblePromptIds(
    parseMessageFields(attempt.http.bodyText, "ChatGPT chat"),
  );
  const hasNewPrompt = promptIds.some(function isPromptNew(promptId) {
    return promptIdsBefore.includes(promptId) == false;
  });

  if (hasNewPrompt) {
    return "saved";
  }

  return "not-saved";
}

// A rate limit, a slow request or a ChatGPT outage may pass, so the check runs
// again. Signing out or a refusal will not pass by waiting, so it stops the wait.
function requireRetryableCheck(
  httpStatus: number,
  checkedPart: string,
): SavedPromptCheck {
  const isRateLimited = httpStatus == 429;

  if (isRateLimited) {
    return "rate-limited";
  }

  const failedStatus = getReplyStatusForFailedHttp(httpStatus);

  switch (failedStatus.kind) {
    case "busy":
      return "not-saved";
    case "signed-out":
      throw new Error("ChatGPT is signed out in Chrome.");
  }

  throw new Error(`${checkedPart} answered HTTP ${httpStatus}.`);
}

// Reads what the background process sent back for a detached ask. Anything else
// stops the command, so a broken reply is never printed as a conversation id.
export function parseDetachedAsk(unparsedAnswer: unknown): DetachedAsk {
  const unreadableAsk = new Error(
    "Background Chrome process sent a detached ask it could not read.",
  );

  if (typeof unparsedAnswer != "object" || unparsedAnswer == null) {
    throw unreadableAsk;
  }

  const conversation: unknown = Reflect.get(unparsedAnswer, "conversation");
  const url: unknown = Reflect.get(unparsedAnswer, "url");
  const hasConversationId =
    typeof conversation == "string" && isExactConversationId(conversation);
  const hasUrl = typeof url == "string" && URL.canParse(url);

  if (hasConversationId == false || hasUrl == false) {
    throw unreadableAsk;
  }

  return { conversation, url };
}
