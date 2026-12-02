// Waits until a new assistant reply stops growing.
// The page function that reads the replies stays with each site.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";

export async function readUniqueReplies(
  page: ChromeTab,
  readInPage: () => string[],
): Promise<string[]> {
  const replies = await page.evaluate(readInPage);
  const uniqueReplies = new Set(replies);

  return [...uniqueReplies];
}

export async function readSettledReplies(
  page: ChromeTab,
  readInPage: () => string[],
): Promise<string[]> {
  // Older turns can finish drawing after the page opens.
  // Wait until the same list appears twice, so those turns are not a new reply.
  const settleDelayMilliseconds = 250;
  const settleTimeoutMilliseconds = 2_000;
  const deadline = Date.now() + settleTimeoutMilliseconds;
  let previousReplies = await readReplySnapshot(page, readInPage);

  while (Date.now() < deadline) {
    await setTimeout(settleDelayMilliseconds);

    const currentReplies = await readReplySnapshot(page, readInPage);

    if (currentReplies == null) continue;

    if (previousReplies == null) {
      previousReplies = currentReplies;
      continue;
    }

    const areTurnsUnchanged = sameReplyList(previousReplies, currentReplies);

    if (areTurnsUnchanged) return currentReplies;

    previousReplies = currentReplies;
  }

  if (previousReplies == null) return [];

  return previousReplies;
}

export async function waitForSettledReply(
  page: ChromeTab,
  readInPage: () => string[],
  previousReplies: readonly string[],
  timeoutMs: number,
  listener: ReplyListener | undefined,
  siteLabel: string,
): Promise<string> {
  // Let streaming text finish before comparing replies; poll more often while waiting.
  const settleDelayMilliseconds = 300;
  const pollDelayMilliseconds = 250;
  const deadline = Date.now() + timeoutMs;
  let announcedReply = "";

  while (Date.now() < deadline) {
    const replies = await readReplySnapshot(page, readInPage);

    if (replies == null) {
      await setTimeout(pollDelayMilliseconds);
      continue;
    }

    const newestReply = readExtendedReply(replies, previousReplies);

    if (newestReply == null) {
      await setTimeout(pollDelayMilliseconds);
      continue;
    }

    announcedReply = await announceReply(listener, announcedReply, newestReply);

    await setTimeout(settleDelayMilliseconds);

    const settledReplies = await readReplySnapshot(page, readInPage);

    if (settledReplies == null) {
      await setTimeout(pollDelayMilliseconds);
      continue;
    }

    const settledReply = readExtendedReply(settledReplies, previousReplies);

    if (settledReply == null) {
      await setTimeout(pollDelayMilliseconds);
      continue;
    }

    announcedReply = await announceReply(
      listener,
      announcedReply,
      settledReply,
    );

    const isSettled = settledReply == newestReply;

    if (isSettled) return settledReply;

    await setTimeout(pollDelayMilliseconds);
  }

  throw new Error(
    `Timed out waiting for a new ${siteLabel} reply after ${timeoutMs}ms`,
  );
}

async function readReplySnapshot(
  page: ChromeTab,
  readInPage: () => string[],
): Promise<string[] | undefined> {
  try {
    return await readUniqueReplies(page, readInPage);
  } catch (error) {
    if (error instanceof Error == false) throw error;

    const pageNavigated = error.message.includes(
      "Execution context was destroyed",
    );

    if (pageNavigated == false) throw error;

    return undefined;
  }
}

function readExtendedReply(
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

function sameReplyList(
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

async function announceReply(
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
