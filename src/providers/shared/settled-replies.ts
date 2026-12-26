// Waits until a new assistant reply stops growing.
// The page function that reads the replies stays with each site.

import { setTimeout } from "node:timers/promises";
import { type ChromeTab, isNavigationError } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  getAnswerWordsFromPage,
  tidyAnswerWords,
} from "@/providers/shared/answer-words-reader.ts";
import { getHumanCheckWords } from "@/providers/shared/human-check.ts";

// A site can pause between parts of one answer with no Stop button for a moment.
// A reply counts as finished only when it is still the same after this wait.
const FINISHED_REPLY_RECHECK_MILLISECONDS = 1_500;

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

    if (currentReplies == null) {
      continue;
    }

    if (previousReplies == null) {
      previousReplies = currentReplies;
      continue;
    }

    const areTurnsUnchanged = isSameReplyList(previousReplies, currentReplies);

    if (areTurnsUnchanged) {
      return currentReplies;
    }

    previousReplies = currentReplies;
  }

  if (previousReplies == null) {
    return [];
  }

  return previousReplies;
}

export interface FailureReading {
  getInPage: () => string | null;
  // The message on the page just before the prompt was sent, null when there
  // was none. Without it, the message is read when the wait begins, and one
  // that shows right after the click then counts as an older one.
  shownBeforeSend?: string | null | undefined;
}

export async function waitForSettledReply(
  page: ChromeTab,
  getInPage: () => string[],
  previousReplies: readonly string[],
  timeoutMs: number,
  listener: ReplyListener | undefined,
  siteLabel: string,
  failureReading?: FailureReading,
  stopSelectors: readonly string[] = [],
): Promise<string> {
  // Let streaming text finish before comparing replies; poll more often while waiting.
  const settleDelayMilliseconds = 300;
  const pollDelayMilliseconds = 250;
  const deadline = Date.now() + timeoutMs;
  const getFailureInPage = failureReading?.getInPage;
  let announcedReply = "";
  // A failure message already on the page belongs to an older ask.
  let earlierFailure = failureReading?.shownBeforeSend;

  // biome-ignore lint/plugin: null means the page was read and showed no message
  if (earlierFailure === undefined) {
    earlierFailure = await getPageFailure(page, getFailureInPage);
  }

  while (Date.now() < deadline) {
    const replies = await getReplySnapshot(page, getInPage);

    if (replies == null) {
      await setTimeout(pollDelayMilliseconds);
      continue;
    }

    const newestReply = findExtendedReply(replies, previousReplies);

    if (newestReply == null) {
      const failure = await getPageFailure(page, getFailureInPage);
      const hasNewFailure = failure != null && failure != earlierFailure;

      if (hasNewFailure) {
        throw new Error(`${siteLabel} failed: ${failure}`);
      }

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

    const settledReply = findExtendedReply(settledReplies, previousReplies);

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

      if (isStreaming == false) {
        const isStillFinished = await isReplyStillFinished(
          page,
          getInPage,
          previousReplies,
          settledReply,
          stopSelectors,
        );

        if (isStillFinished) {
          return settledReply;
        }
      }
    }

    await setTimeout(pollDelayMilliseconds);
  }

  const timeoutMessage = `Timed out waiting for a new ${siteLabel} reply after ${timeoutMs}ms`;
  const hasUnfinishedReply = announcedReply.length > 0;

  // A cut reply is an error, so the caller never saves it as a full answer.
  if (hasUnfinishedReply) {
    throw new Error(
      `${timeoutMessage}. The reply was not finished: ${announcedReply.length} characters so far.`,
    );
  }

  // The message was there before the wait began, and still no answer came.
  if (earlierFailure != null) {
    throw new Error(`${timeoutMessage}. The page shows: ${earlierFailure}`);
  }

  // Read only now, because a site can also pass its check by itself.
  const humanCheckWords = await getPageFailure(page, getHumanCheckWords);

  if (humanCheckWords != null) {
    throw new Error(
      `${timeoutMessage}. The page shows: ${humanCheckWords}. When no other command is using the bridge Chrome, run "bridge chrome stop", ask again with --show, and pass the check in the ${siteLabel} tab.`,
    );
  }

  throw new Error(timeoutMessage);
}

async function isReplyStillFinished(
  page: ChromeTab,
  getInPage: () => string[],
  previousReplies: readonly string[],
  finishedReply: string,
  stopSelectors: readonly string[],
): Promise<boolean> {
  await setTimeout(FINISHED_REPLY_RECHECK_MILLISECONDS);

  const laterReplies = await getReplySnapshot(page, getInPage);

  if (laterReplies == null) {
    return false;
  }

  const laterReply = findExtendedReply(laterReplies, previousReplies);
  const isSameReply = laterReply == finishedReply;

  if (isSameReply == false) {
    return false;
  }

  const isStreaming = await isStopButtonShown(page, stopSelectors);

  return isStreaming == false;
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

      if (isVisible) {
        visibleCount += 1;
      }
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
    if (isNavigationError(error) == false) {
      throw error;
    }

    return true;
  }
}

export async function getPageFailure(
  page: ChromeTab,
  getFailureInPage: (() => string | null) | undefined,
): Promise<string | null> {
  if (getFailureInPage == null) {
    return null;
  }

  try {
    return await page.evaluate(getFailureInPage);
  } catch (error) {
    if (isNavigationError(error) == false) {
      throw error;
    }

    return null;
  }
}

async function getReplySnapshot(
  page: ChromeTab,
  getInPage: () => string[],
): Promise<string[] | undefined> {
  try {
    const replies = await getAnswerWordsFromPage(page, getInPage);

    return replies.map(tidyAnswerWords);
  } catch (error) {
    if (isNavigationError(error) == false) {
      throw error;
    }

    return undefined;
  }
}

function findExtendedReply(
  replies: readonly string[],
  previousReplies: readonly string[],
): string | undefined {
  const hasNewTurn = replies.length > previousReplies.length;

  if (hasNewTurn == false) {
    return undefined;
  }

  for (let index = 0; index < previousReplies.length; index += 1) {
    const sameTurn = replies[index] == previousReplies[index];

    if (sameTurn == false) {
      return undefined;
    }
  }

  return replies.at(-1);
}

function isSameReplyList(
  earlierReplies: readonly string[],
  laterReplies: readonly string[],
): boolean {
  const sameLength = earlierReplies.length == laterReplies.length;

  if (sameLength == false) {
    return false;
  }

  for (let index = 0; index < earlierReplies.length; index += 1) {
    const sameTurn = earlierReplies[index] == laterReplies[index];

    if (sameTurn == false) {
      return false;
    }
  }

  return true;
}

async function sendGrowingReply(
  listener: ReplyListener | undefined,
  announcedReply: string,
  replyMessage: string,
): Promise<string> {
  if (listener == null) {
    return replyMessage;
  }

  const isUnchanged = replyMessage == announcedReply;

  if (isUnchanged) {
    return announcedReply;
  }

  await listener.receive(replyMessage);

  return replyMessage;
}
