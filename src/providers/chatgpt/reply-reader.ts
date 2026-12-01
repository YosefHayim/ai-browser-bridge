// Reads the assistant replies on the ChatGPT page.
// It waits until the newest reply stops growing, and reports the text each time it changes.

import { setTimeout as delay } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";

export async function readReplies(page: ChromeTab): Promise<string[]> {
  const replies = await page.evaluate(readAssistantReplies);
  const uniqueReplies = new Set(replies);

  return [...uniqueReplies];
}

export async function waitForReply(
  page: ChromeTab,
  previousCount: number,
  timeoutMs: number,
  listener?: ReplyListener,
): Promise<string> {
  // Let streaming text finish before comparing replies; poll more often while waiting.
  const settleDelayMilliseconds = 300;
  const pollDelayMilliseconds = 250;
  const deadline = Date.now() + timeoutMs;
  let announcedReply = "";

  while (Date.now() < deadline) {
    const replies = await readReplies(page);
    const newestReply = readNewestReply(replies, previousCount);

    if (newestReply == null) {
      await delay(pollDelayMilliseconds);
      continue;
    }

    announcedReply = await announceReply(listener, announcedReply, newestReply);

    await delay(settleDelayMilliseconds);

    const settledReplies = await readReplies(page);
    const settledReply = readNewestReply(settledReplies, previousCount);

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
    `Timed out waiting for a new ChatGPT reply after ${timeoutMs}ms`,
  );
}

function readNewestReply(
  replies: string[],
  previousCount: number,
): string | undefined {
  const isNewReplyMissing = replies.length <= previousCount;

  if (isNewReplyMissing) return undefined;

  return replies.at(-1);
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
  const nodes = Array.from(
    document.querySelectorAll(
      '[data-message-author-role="assistant"], [data-content-search-unit-key$=":assistant"]',
    ),
  );

  for (const node of nodes) {
    // Collapsed DOM whitespace makes duplicate replies compare reliably.
    // "The\n  branch" becomes "The branch".
    const rawReply = node.textContent ?? "";
    let reply = "";
    let previousWasSpace = false;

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
    const isReplyEmpty = reply.length == 0;

    if (isReplyEmpty) continue;

    replies.push(reply);
  }

  return replies;
}
