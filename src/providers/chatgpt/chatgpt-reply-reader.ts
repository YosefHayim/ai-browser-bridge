// Reads the assistant replies on the ChatGPT page.
// It waits until a new reply stops growing and ChatGPT's saved copy says it is
// over, and ignores turns already on the page.

import { setTimeout } from "node:timers/promises";
import { type ChromeTab, isNavigationError } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import { refuseFailedReply } from "./failed-reply.ts";
import { getLivePageStatus } from "./live-page-status.ts";
import { getSavedAnswerProgress } from "./saved-conversation.ts";

export async function getReplies(page: ChromeTab): Promise<string[]> {
  const replies = await page.evaluate(getAssistantReplies);
  const uniqueReplies = new Set(replies);

  return [...uniqueReplies];
}

export async function getSettledReplies(page: ChromeTab): Promise<string[]> {
  // Older turns can finish drawing after the page opens.
  // Wait until the same list appears twice, so those turns are not a new reply.
  const settleDelayMilliseconds = 250;
  const settleTimeoutMilliseconds = 2_000;
  const deadline = Date.now() + settleTimeoutMilliseconds;
  let previousReplies = await getReplySnapshot(page);

  while (Date.now() < deadline) {
    await setTimeout(settleDelayMilliseconds);

    const currentReplies = await getReplySnapshot(page);

    if (currentReplies == null) continue;

    if (previousReplies == null) {
      previousReplies = currentReplies;
      continue;
    }

    const sameTurns = isSameReplyList(previousReplies, currentReplies);

    if (sameTurns) return currentReplies;

    previousReplies = currentReplies;
  }

  if (previousReplies == null) return [];

  return previousReplies;
}

export async function waitForReply(
  page: ChromeTab,
  previousReplies: readonly string[],
  timeoutMs: number,
  listener?: ReplyListener,
): Promise<string> {
  // Let streaming text finish before comparing replies; poll more often while waiting.
  const settleDelayMilliseconds = 300;
  const pollDelayMilliseconds = 250;
  // Asks the saved copy at most this often, so ChatGPT does not rate-limit it.
  const savedCopyDelayMilliseconds = 2_000;
  const deadline = Date.now() + timeoutMs;
  let announcedReply = "";

  while (Date.now() < deadline) {
    await refuseFailedReply(page);

    const replies = await getReplySnapshot(page);

    if (replies == null) {
      await setTimeout(pollDelayMilliseconds);
      continue;
    }

    const newestReply = pickExtendedReply(replies, previousReplies);

    if (newestReply == null) {
      await setTimeout(pollDelayMilliseconds);
      continue;
    }

    announcedReply = await sendGrowingReply(
      listener,
      announcedReply,
      newestReply,
    );

    await setTimeout(settleDelayMilliseconds);

    const settledReplies = await getReplySnapshot(page);

    if (settledReplies == null) {
      await setTimeout(pollDelayMilliseconds);
      continue;
    }

    const settledReply = pickExtendedReply(settledReplies, previousReplies);

    if (settledReply == null) {
      await setTimeout(pollDelayMilliseconds);
      continue;
    }

    announcedReply = await sendGrowingReply(
      listener,
      announcedReply,
      settledReply,
    );

    const isSettled = settledReply == newestReply;

    if (isSettled) {
      const savedAnswerProgress = await getSavedAnswerProgress(page);
      const isAnswerStillComing = savedAnswerProgress == "coming";

      if (isAnswerStillComing) {
        await setTimeout(savedCopyDelayMilliseconds);
        continue;
      }

      // The saved copy can refuse to answer, for example with "Too many
      // requests" while ChatGPT searches the web. The page then shows only the
      // short opening line, so its Stop button decides whether more is coming.
      const isSavedCopyUnread = savedAnswerProgress == "unknown";

      if (isSavedCopyUnread) {
        const isPageStillReplying = await isStopButtonShown(page);

        if (isPageStillReplying) {
          await setTimeout(savedCopyDelayMilliseconds);
          continue;
        }
      }

      // A reply cut off by a failure stops growing too, so it is not an answer.
      await refuseFailedReply(page);

      return settledReply;
    }

    await setTimeout(pollDelayMilliseconds);
  }

  throw new Error(
    `Timed out waiting for a new ChatGPT reply after ${timeoutMs}ms`,
  );
}

// While the page navigates it cannot show a finished reply, so keep waiting.
async function isStopButtonShown(page: ChromeTab): Promise<boolean> {
  try {
    const liveStatus = await getLivePageStatus(page);

    return liveStatus.streaming;
  } catch (error) {
    if (isNavigationError(error) == false) throw error;

    return true;
  }
}

// The replies on the page, or undefined while the page navigates.
export async function getReplySnapshot(
  page: ChromeTab,
): Promise<string[] | undefined> {
  try {
    return await getReplies(page);
  } catch (error) {
    if (isNavigationError(error) == false) throw error;

    return undefined;
  }
}

function pickExtendedReply(
  replies: readonly string[],
  previousReplies: readonly string[],
): string | undefined {
  const hasNewTurn = replies.length > previousReplies.length;

  if (hasNewTurn == false) return undefined;

  for (let index = 0; index < previousReplies.length; index += 1) {
    const sameTurn = replies[index] == previousReplies[index];

    if (sameTurn == false) return undefined;
  }

  return replies.at(-1);
}

function isSameReplyList(
  earlierReplies: readonly string[],
  laterReplies: readonly string[],
): boolean {
  const sameLength = earlierReplies.length == laterReplies.length;

  if (sameLength == false) return false;

  for (let index = 0; index < earlierReplies.length; index += 1) {
    const sameTurn = earlierReplies[index] == laterReplies[index];

    if (sameTurn == false) return false;
  }

  return true;
}

async function sendGrowingReply(
  listener: ReplyListener | undefined,
  announcedReply: string,
  reply: string,
): Promise<string> {
  if (listener == null) return reply;

  const isUnchanged = reply == announcedReply;

  if (isUnchanged) return announcedReply;

  await listener.receive(reply);

  return reply;
}

function getAssistantReplies(): string[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const replies: string[] = [];
  // The turn wrapper includes the screen-reader label. Its text is "ChatGPT said: pong".
  // The message node is only the reply, for example "pong".
  let answerNodes = Array.from(
    document.querySelectorAll('[data-markdown-text-style="assistant-message"]'),
  );

  const hasNoAnswerNode = answerNodes.length == 0;

  if (hasNoAnswerNode) {
    answerNodes = Array.from(
      document.querySelectorAll(
        '[data-message-author-role="assistant"], [data-content-search-unit-key$=":assistant"]',
      ),
    );
  }

  for (const answerNode of answerNodes) {
    // Collapsed DOM whitespace makes duplicate replies compare reliably.
    // "The\n  branch" becomes "The branch".
    const spacedReply = answerNode.textContent ?? "";
    let reply = "";
    let wasPreviousSpace = false;

    for (const character of spacedReply) {
      const space = " \n\r\t\f\v\u00a0".includes(character);

      if (space) {
        wasPreviousSpace = reply.length > 0;
        continue;
      }

      if (wasPreviousSpace) reply += " ";

      wasPreviousSpace = false;
      reply += character;
    }
    const isReplyEmpty = reply.length == 0;

    if (isReplyEmpty) continue;

    replies.push(reply);
  }

  return replies;
}
