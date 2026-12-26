// Retries a ChatGPT reply that failed, then waits for the new answer like ask does.
// It clicks only the page's own Retry button on the failed reply.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ChatReply } from "@/chat/ask-chatgpt.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  getReplySnapshot,
  getSettledReplies,
  waitForReply,
} from "./chatgpt-reply-reader.ts";
import { clickFailedReplyRetry, refuseFailedReply } from "./failed-reply.ts";

const replacedReplyPollMilliseconds = 250;

// The pause is checked right before the click, so a command that quits while
// the page is read never leaves a retry running with no one waiting for it.
export async function retryFailedReply(
  page: ChromeTab,
  timeoutMs: number,
  listener?: ReplyListener,
  pauseSignal?: AbortSignal,
): Promise<ChatReply> {
  const deadline = Date.now() + timeoutMs;
  const repliesBeforeRetry = await getSettledReplies(page);

  const isPastDeadline = Date.now() >= deadline;

  if (isPastDeadline) {
    throw new Error("Timed out before clicking Retry. Nothing was retried.");
  }

  const isCommandGone = pauseSignal?.aborted == true;

  if (isCommandGone) {
    throw new Error(
      "The command stopped before the retry. Nothing was retried.",
    );
  }

  await clickFailedReplyRetry(page, deadline);

  // ChatGPT either replaces the failed answer or adds a new one after it.
  // Until the page changes, old words would look like a finished answer. A
  // failed first reply can also be read from a different block than the new
  // answer, so the wait does not depend on what the failed reply showed.
  const repliesAfterRetry = await waitForChangedReplies(
    page,
    repliesBeforeRetry,
    deadline,
  );
  const isFailedAnswerKept = isStartOfReplies(
    repliesBeforeRetry,
    repliesAfterRetry,
  );
  let previousReplies = repliesBeforeRetry;

  if (isFailedAnswerKept == false) {
    previousReplies = repliesBeforeRetry.slice(0, -1);
  }

  const remainingMilliseconds = Math.max(deadline - Date.now(), 0);
  const reply = await waitForReply(
    page,
    previousReplies,
    remainingMilliseconds,
    listener,
  );

  return { provider: "chatgpt", reply, conversationUrl: page.url() };
}

async function waitForChangedReplies(
  page: ChromeTab,
  repliesBeforeRetry: readonly string[],
  deadline: number,
): Promise<string[]> {
  while (Date.now() < deadline) {
    // A new error while the page still shows the old words is a failed retry.
    await refuseFailedReply(page);

    const replies = await getReplySnapshot(page);

    if (replies == null) {
      await setTimeout(replacedReplyPollMilliseconds);
      continue;
    }

    const isSameList =
      replies.length == repliesBeforeRetry.length &&
      isStartOfReplies(repliesBeforeRetry, replies);

    if (isSameList == false) {
      return replies;
    }

    await setTimeout(replacedReplyPollMilliseconds);
  }

  throw new Error(
    "Clicked Retry, but ChatGPT did not start a new reply in time. Check the tab before retrying again.",
  );
}

function isStartOfReplies(
  earlierReplies: readonly string[],
  laterReplies: readonly string[],
): boolean {
  if (laterReplies.length < earlierReplies.length) {
    return false;
  }

  for (let index = 0; index < earlierReplies.length; index += 1) {
    const isSameTurn = earlierReplies[index] == laterReplies[index];

    if (isSameTurn == false) {
      return false;
    }
  }

  return true;
}
