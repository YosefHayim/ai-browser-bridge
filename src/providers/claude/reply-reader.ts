// Reads the assistant replies on the Claude page.
// It waits until a new reply stops growing, and ignores turns already on the page.

import { setTimeout as delay } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";

export async function readReplies(page: ChromeTab): Promise<string[]> {
  const replies = await page.evaluate(readAssistantReplies);
  const uniqueReplies = new Set(replies);

  return [...uniqueReplies];
}

export async function readSettledReplies(page: ChromeTab): Promise<string[]> {
  // Older turns can finish drawing after the page opens.
  // Wait until the same list appears twice, so those turns are not a new reply.
  const settleDelayMilliseconds = 250;
  const settleTimeoutMilliseconds = 2_000;
  const deadline = Date.now() + settleTimeoutMilliseconds;
  let previousReplies = await readReplySnapshot(page);

  while (Date.now() < deadline) {
    await delay(settleDelayMilliseconds);

    const currentReplies = await readReplySnapshot(page);

    if (currentReplies == null) continue;

    if (previousReplies == null) {
      previousReplies = currentReplies;
      continue;
    }

    const sameTurns = sameReplyList(previousReplies, currentReplies);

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
  const deadline = Date.now() + timeoutMs;
  let announcedReply = "";

  while (Date.now() < deadline) {
    const replies = await readReplySnapshot(page);

    if (replies == null) {
      await delay(pollDelayMilliseconds);
      continue;
    }

    const newestReply = readExtendedReply(replies, previousReplies);

    if (newestReply == null) {
      await delay(pollDelayMilliseconds);
      continue;
    }

    announcedReply = await announceReply(listener, announcedReply, newestReply);

    await delay(settleDelayMilliseconds);

    const settledReplies = await readReplySnapshot(page);

    if (settledReplies == null) {
      await delay(pollDelayMilliseconds);
      continue;
    }

    const settledReply = readExtendedReply(settledReplies, previousReplies);

    if (settledReply == null) {
      await delay(pollDelayMilliseconds);
      continue;
    }

    announcedReply = await announceReply(
      listener,
      announcedReply,
      settledReply,
    );

    const isSettled = settledReply == newestReply;

    if (isSettled) return settledReply;

    await delay(pollDelayMilliseconds);
  }

  throw new Error(
    `Timed out waiting for a new Claude reply after ${timeoutMs}ms`,
  );
}

async function readReplySnapshot(
  page: ChromeTab,
): Promise<string[] | undefined> {
  try {
    return await readReplies(page);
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
  left: readonly string[],
  right: readonly string[],
): boolean {
  const sameLength = left.length == right.length;

  if (sameLength == false) return false;

  for (let index = 0; index < left.length; index += 1) {
    const sameTurn = left[index] == right[index];

    if (sameTurn == false) return false;
  }

  return true;
}

async function announceReply(
  listener: ReplyListener | undefined,
  announcedReply: string,
  replyText: string,
): Promise<string> {
  if (listener == null) return replyText;

  const isUnchanged = replyText == announcedReply;

  if (isUnchanged) return announcedReply;

  await listener.receive(replyText);

  return replyText;
}

function readAssistantReplies(): string[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const replies: string[] = [];
  const nodes = document.querySelectorAll(".standard-markdown");
  var reply = "";
  var previousWasSpace = false;

  for (const node of nodes) {
    const insideUser = node.closest('[data-testid="user-message"]');

    if (insideUser != null) continue;

    const rawReply = node.textContent ?? "";

    reply = "";
    previousWasSpace = false;

    for (const character of rawReply) {
      const space = " \n\r\t\f\v\u00a0".includes(character);

      if (space) {
        previousWasSpace = reply.length > 0;
        continue;
      }

      if (previousWasSpace) reply += " ";

      previousWasSpace = false;
      reply += character;
    }

    if (reply.length == 0) continue;

    replies.push(reply);
  }

  return replies;
}
