// Waits until a new assistant reply stops growing.
// The page function that reads the replies stays with each site.

import { setTimeout } from "node:timers/promises";
import { type ChromeTab, isNavigationError } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  getAnswerWordsFromPage,
  tidyAnswerWords,
} from "@/providers/shared-page/answer-words-reader.ts";

export async function getUniqueReplies(
  page: ChromeTab,
  getInPage: () => string[],
): Promise<string[]> {
  const replies = await getAnswerWordsFromPage(page, getInPage);
  const uniqueReplies = new Set(replies.map(tidyAnswerWords));

  return [...uniqueReplies];
}

export async function getSettledReplies(
  page: ChromeTab,
  getInPage: () => string[],
): Promise<string[]> {
  // Older turns can finish drawing after the page opens.
  // Wait until the same list appears twice, so those turns are not a new reply.
  const settleDelayMilliseconds = 250;
  const settleTimeoutMilliseconds = 2_000;
  const deadline = Date.now() + settleTimeoutMilliseconds;
  let previousReplies = await getReplySnapshot(page, getInPage);

  while (Date.now() < deadline) {
    await setTimeout(settleDelayMilliseconds);

    const currentReplies = await getReplySnapshot(page, getInPage);

    if (currentReplies == null) continue;

    if (previousReplies == null) {
      previousReplies = currentReplies;
      continue;
    }

    const areTurnsUnchanged = isSameReplyList(previousReplies, currentReplies);

    if (areTurnsUnchanged) return currentReplies;

    previousReplies = currentReplies;
  }

  if (previousReplies == null) return [];

  return previousReplies;
}

export async function waitForSettledReply(
  page: ChromeTab,
  getInPage: () => string[],
  previousReplies: readonly string[],
  timeoutMs: number,
  listener: ReplyListener | undefined,
  siteLabel: string,
  getFailureInPage?: () => string | null,
  stopSelectors: readonly string[] = [],
): Promise<string> {
  // Let streaming text finish before comparing replies; poll more often while waiting.
  const settleDelayMilliseconds = 300;
  const pollDelayMilliseconds = 250;
  const deadline = Date.now() + timeoutMs;
  let announcedReply = "";
  // A failure message already on the page belongs to an older ask.
  const earlierFailure = await getPageFailure(page, getFailureInPage);

  while (Date.now() < deadline) {
    const replies = await getReplySnapshot(page, getInPage);

    if (replies == null) {
      await setTimeout(pollDelayMilliseconds);
      continue;
    }

    const newestReply = pickExtendedReply(replies, previousReplies);

    if (newestReply == null) {
      const failure = await getPageFailure(page, getFailureInPage);
      const hasNewFailure = failure != null && failure != earlierFailure;

      if (hasNewFailure) throw new Error(`${siteLabel} failed: ${failure}`);

      await setTimeout(pollDelayMilliseconds);
      continue;
    }

    announcedReply = await sendGrowingReply(
      listener,
      announcedReply,
      newestReply,
    );

    await setTimeout(settleDelayMilliseconds);

    const settledReplies = await getReplySnapshot(page, getInPage);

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
      // A site can pause for longer than the settle wait, for example before a
      // long code block. Its Stop button shows the reply is not over yet.
      const isStreaming = await isStopButtonShown(page, stopSelectors);

      if (isStreaming == false) return settledReply;
    }

    await setTimeout(pollDelayMilliseconds);
  }

  throw new Error(
    `Timed out waiting for a new ${siteLabel} reply after ${timeoutMs}ms`,
  );
}

// Playwright serializes this function into the page, where tsx's __name helper is unavailable.
// Keep every helper inline so no nested named function is rewritten during bundling.
// A hidden leftover Stop node is not a reply that is still streaming.
export function countVisibleStopButtons(
  stopSelectors: readonly string[],
): number {
  let visibleCount = 0;

  for (const stopSelector of stopSelectors) {
    const stopButtons = document.querySelectorAll(stopSelector);

    for (const stopButton of stopButtons) {
      const isVisible = stopButton.checkVisibility({
        checkVisibilityCSS: true,
      });

      if (isVisible) visibleCount += 1;
    }
  }

  return visibleCount;
}

async function isStopButtonShown(
  page: ChromeTab,
  stopSelectors: readonly string[],
): Promise<boolean> {
  try {
    const stopButtonCount = await page.evaluate(
      countVisibleStopButtons,
      stopSelectors,
    );

    return stopButtonCount > 0;
  } catch (error) {
    // While the page navigates it cannot show a finished reply.
    if (isNavigationError(error) == false) throw error;

    return true;
  }
}

async function getPageFailure(
  page: ChromeTab,
  getFailureInPage: (() => string | null) | undefined,
): Promise<string | null> {
  if (getFailureInPage == null) return null;

  try {
    return await page.evaluate(getFailureInPage);
  } catch (error) {
    if (isNavigationError(error) == false) throw error;

    return null;
  }
}

async function getReplySnapshot(
  page: ChromeTab,
  getInPage: () => string[],
): Promise<string[] | undefined> {
  try {
    return await getUniqueReplies(page, getInPage);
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
  replyMessage: string,
): Promise<string> {
  if (listener == null) return replyMessage;

  const isUnchanged = replyMessage == announcedReply;

  if (isUnchanged) return announcedReply;

  await listener.receive(replyMessage);

  return replyMessage;
}
