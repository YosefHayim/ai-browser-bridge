import { setTimeout as delay } from "node:timers/promises";
import type { ChromeTab } from "@/browser/browser-controller.ts";

export async function readReplies(page: ChromeTab): Promise<string[]> {
  const replies = await page.evaluate(readAssistantReplies);
  const uniqueReplies = new Set(replies);
  return [...uniqueReplies];
}

export async function waitForReply(
  page: ChromeTab,
  previousCount: number,
  timeoutMs: number,
): Promise<string> {
  // Let streaming text finish before comparing replies; poll more often while waiting.
  const settleDelayMilliseconds = 300;
  const pollDelayMilliseconds = 250;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const replies = await readReplies(page);
    const isNewReplyMissing = replies.length <= previousCount;
    if (isNewReplyMissing) {
      await delay(pollDelayMilliseconds);
      continue;
    }

    // ChatGPT renders replies in DOM order, so the newest one is last.
    const newestReply = replies.at(-1);
    const isNewestMissing = newestReply == null;
    if (isNewestMissing) {
      await delay(pollDelayMilliseconds);
      continue;
    }

    await delay(settleDelayMilliseconds);
    const settledReplies = await readReplies(page);

    // Compare the last reply again after the settle wait to catch streaming updates.
    const isSettled = settledReplies.at(-1) == newestReply;
    if (isSettled) return newestReply;

    await delay(pollDelayMilliseconds);
  }

  throw new Error(`Timed out waiting for a new ChatGPT reply after ${timeoutMs}ms`);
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
    const reply = (node.textContent ?? "").replace(/\s+/g, " ").trim();
    const isReplyEmpty = reply.length == 0;
    if (isReplyEmpty) continue;

    replies.push(reply);
  }

  return replies;
}
