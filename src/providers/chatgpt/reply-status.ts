// Tells where a ChatGPT reply stands, for bridge wait to ask again and again.
// The saved copy says whether the reply is still coming or done. Only the open
// tab of the chat shows a failed reply, so that tab is read when one is open.

import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import { type ChromeTab, isNavigationError } from "@/browser/playwright-tab.ts";
import { parseConversationIdFromUrl } from "@/chat/remembered-conversation.ts";
import { collapseSpaces } from "@/common/text-characters.ts";
import { listVisiblePromptIds } from "@/providers/chatgpt/saved-conversation/find-by-prompt.ts";
import { findNewestReply } from "@/providers/chatgpt/saved-conversation/newest-reply.ts";
import {
  type ChatGptAttempt,
  type ChatGptHttp,
  tryGetChatGpt,
} from "./chatgpt-api.ts";
import { chatgpt } from "./chatgpt-provider.ts";
import { getConversationApiPath } from "./conversation-http.ts";
import { describeFailedReply, getFailedReply } from "./failed-reply.ts";
import { parseMessageFields } from "./message-fields.ts";

// pending: still on its way. canSeeFailure says whether a tab of the chat is
// open, because without one a failed reply looks the same as a slow one.
// busy: ChatGPT or the page could not answer this time, so ask again later.
export type ReplyStatus =
  | { kind: "pending"; canSeeFailure: boolean }
  | { kind: "done"; answer: string }
  | { kind: "failed"; error: string }
  | { kind: "missing" }
  | { kind: "busy"; reason: string }
  | { kind: "signed-out" }
  | { kind: "refused"; httpStatus: number }
  | { kind: "session-refused"; httpStatus: number };

export async function getReplyStatus(
  browser: AttachedChrome,
  conversationId: string,
): Promise<ReplyStatus> {
  // Any ChatGPT tab can read the saved copy, so none is opened when one exists.
  let readingTab = await browser.findOpenPage(isChatGptTab);

  if (readingTab == null) {
    readingTab = await browser.findOrOpenPage(chatgpt.homeUrl);
  }

  let attempt: ChatGptAttempt;

  try {
    attempt = await tryGetChatGpt(
      readingTab,
      getConversationApiPath(conversationId),
    );
  } catch (error: unknown) {
    // The tab moved to another page while the call ran.
    if (isNavigationError(error)) {
      return { kind: "busy", reason: "The ChatGPT tab changed page." };
    }

    throw error;
  }

  switch (attempt.kind) {
    case "unreachable":
      return { kind: "busy", reason: attempt.reason };
    case "signed-out":
      return { kind: "signed-out" };
    case "session-failed": {
      const sessionStatus = getReplyStatusForFailedHttp(attempt.sessionStatus);

      // The sign-in check refused, not the conversation, so the message says so.
      if (sessionStatus.kind == "refused") {
        return {
          kind: "session-refused",
          httpStatus: sessionStatus.httpStatus,
        };
      }

      return sessionStatus;
    }
    case "answered":
      return await getSavedReplyStatus(browser, conversationId, attempt.http);
  }
}

// A detached ask leaves its tab open for bridge wait. Once the reply is read,
// nothing needs that tab, so it closes instead of piling up.
export async function closeFinishedChatTab(
  browser: AttachedChrome,
  conversationId: string,
): Promise<void> {
  const chatTab = await browser.findOpenPage(
    function isFinishedChatTab(tabUrl) {
      return isChatGptConversationTab(tabUrl, conversationId);
    },
  );

  await chatTab?.close();
}

// A tab counts only on ChatGPT itself, so a page elsewhere whose address
// ends in the same id is never read or clicked as this conversation.
// The id is read from the path alone, so "?q=/c/<id>" or "#/c/<id>" names no conversation.
export function isChatGptConversationTab(
  tabUrl: string,
  conversationId: string,
): boolean {
  if (isChatGptTab(tabUrl) == false) {
    return false;
  }

  return parseConversationIdFromUrl(new URL(tabUrl).pathname) == conversationId;
}

function isChatGptTab(tabUrl: string): boolean {
  const canReadUrl = URL.canParse(tabUrl);

  if (canReadUrl == false) {
    return false;
  }

  return new URL(tabUrl).origin == new URL(chatgpt.homeUrl).origin;
}

async function getSavedReplyStatus(
  browser: AttachedChrome,
  conversationId: string,
  conversationHttp: ChatGptHttp,
): Promise<ReplyStatus> {
  // A chat ChatGPT has not saved yet has no saved copy.
  const isNotSavedYet = conversationHttp.status == 404;

  if (isNotSavedYet) {
    return { kind: "missing" };
  }

  const isSuccess =
    conversationHttp.status >= 200 && conversationHttp.status < 300;

  if (isSuccess == false) {
    return getReplyStatusForFailedHttp(conversationHttp.status);
  }

  const conversationFields = parseMessageFields(
    conversationHttp.bodyText,
    "ChatGPT chat",
  );
  const newestReply = findNewestReply(conversationFields);
  const savedPromptCount = listVisiblePromptIds(conversationFields).length;

  switch (newestReply.kind) {
    // A reply that failed partway can be saved as done with the words written
    // before it failed, so the open tab of the chat is asked first.
    case "done": {
      const tabStatus = await getOpenTabStatus(
        browser,
        conversationId,
        newestReply.prompt,
        savedPromptCount,
      );
      const hasFailedOnPage = tabStatus.kind == "failed";

      if (hasFailedOnPage) {
        return tabStatus;
      }

      return { kind: "done", answer: newestReply.answer };
    }
    // A chat saved a moment before its prompt is treated like one not saved yet.
    case "no-prompt":
      return { kind: "missing" };
    case "waiting":
      return await getOpenTabStatus(
        browser,
        conversationId,
        newestReply.prompt,
        savedPromptCount,
      );
  }
}

// The saved copy never keeps the failure itself: a failed reply stays on its
// way there, or is saved as done with the words written before it failed. Only
// the page shows the failure, and it counts only for the same prompt.
// The page shows no prompt id, so the tab must show as many prompts as the
// saved copy, and its last prompt must have the same words. A tab left open
// before the newest prompt was sent shows fewer prompts, so its old failure is
// never taken for a new one.
async function getOpenTabStatus(
  browser: AttachedChrome,
  conversationId: string,
  newestPrompt: string,
  savedPromptCount: number,
): Promise<ReplyStatus> {
  const chatTab = await browser.findOpenPage(function isWaitedChatTab(tabUrl) {
    return isChatGptConversationTab(tabUrl, conversationId);
  });

  if (chatTab == null) {
    return { kind: "pending", canSeeFailure: false };
  }

  const shownPromptCount = await countTabPrompts(chatTab);
  const isTabUpToDate = shownPromptCount == savedPromptCount;

  if (isTabUpToDate == false) {
    return { kind: "pending", canSeeFailure: false };
  }

  const failedReply = await getFailedReply(chatTab, false);

  if (failedReply == null) {
    return { kind: "pending", canSeeFailure: true };
  }

  const isFailureOfNewestPrompt =
    collapseSpaces(failedReply.prompt) == collapseSpaces(newestPrompt);

  if (isFailureOfNewestPrompt == false) {
    return { kind: "pending", canSeeFailure: true };
  }

  return {
    kind: "failed",
    error: describeFailedReply(failedReply.message, chatTab.url()),
  };
}

// The number of prompts the tab shows, or null when it shows no chat or
// changed page while it was read.
async function countTabPrompts(chatTab: ChromeTab): Promise<number | null> {
  let shownPromptCount: unknown;

  try {
    shownPromptCount = await chatTab.evaluate(countShownPrompts);
  } catch (error: unknown) {
    if (isNavigationError(error)) {
      return null;
    }

    throw error;
  }

  const isCount = Number.isInteger(shownPromptCount);

  if (isCount == false) {
    return null;
  }

  return Number(shownPromptCount);
}

function countShownPrompts(): number | null {
  // Playwright sends this function into the page, so it uses nothing from outside.
  // The same prompt marks the failed reply banner reads.
  const conversation = document.querySelector(
    "[data-chatgpt-conversation-selection-target]",
  );

  if (conversation == null) {
    return null;
  }

  return conversation.querySelectorAll(
    '[data-content-search-unit-key$=":user"]',
  ).length;
}

// Reads the status the background process sent back. Every kind is checked
// field by field, so a broken or unknown reply stops wait instead of being
// taken as an answer.
export function parseReplyStatus(unparsedAnswer: unknown): ReplyStatus {
  const unreadableStatus = new Error(
    "Background Chrome process sent a wait status it could not read.",
  );

  if (typeof unparsedAnswer != "object" || unparsedAnswer == null) {
    throw unreadableStatus;
  }

  const kind: unknown = Reflect.get(unparsedAnswer, "kind");

  switch (kind) {
    case "pending": {
      const canSeeFailure: unknown = Reflect.get(
        unparsedAnswer,
        "canSeeFailure",
      );

      if (typeof canSeeFailure != "boolean") {
        throw unreadableStatus;
      }

      return { kind: "pending", canSeeFailure };
    }
    case "done": {
      const answer: unknown = Reflect.get(unparsedAnswer, "answer");

      if (typeof answer != "string") {
        throw unreadableStatus;
      }

      return { kind: "done", answer };
    }
    case "failed": {
      const error: unknown = Reflect.get(unparsedAnswer, "error");

      if (typeof error != "string") {
        throw unreadableStatus;
      }

      return { kind: "failed", error };
    }
    case "missing":
      return { kind: "missing" };
    case "busy": {
      const reason: unknown = Reflect.get(unparsedAnswer, "reason");

      if (typeof reason != "string") {
        throw unreadableStatus;
      }

      return { kind: "busy", reason };
    }
    case "signed-out":
      return { kind: "signed-out" };
    case "refused": {
      const httpStatus: unknown = Reflect.get(unparsedAnswer, "httpStatus");

      if (Number.isInteger(httpStatus) == false) {
        throw unreadableStatus;
      }

      return { kind: "refused", httpStatus: Number(httpStatus) };
    }
    case "session-refused": {
      const httpStatus: unknown = Reflect.get(unparsedAnswer, "httpStatus");

      if (Number.isInteger(httpStatus) == false) {
        throw unreadableStatus;
      }

      return { kind: "session-refused", httpStatus: Number(httpStatus) };
    }
  }

  throw unreadableStatus;
}

// A sign-in problem or a refusal will not pass by waiting; a slow request, a
// rate limit or a ChatGPT outage may, so those are asked again. Only 401 means
// signed out: 403 also comes from blocked or hidden chats.
export function getReplyStatusForFailedHttp(httpStatus: number): ReplyStatus {
  const isSignInNeeded = httpStatus == 401;

  if (isSignInNeeded) {
    return { kind: "signed-out" };
  }

  const isPassing = httpStatus == 408 || httpStatus == 429 || httpStatus >= 500;

  if (isPassing) {
    return { kind: "busy", reason: `HTTP ${httpStatus}` };
  }

  return { kind: "refused", httpStatus };
}
