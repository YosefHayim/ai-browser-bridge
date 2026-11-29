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
  function readNodeText(node: Element): string {
    // Collapsed DOM whitespace makes duplicate replies compare reliably.
    return (node.textContent ?? "").replace(/\s+/g, " ").trim();
  }

  function isNonEmptyReply(candidate: string): boolean {
    return candidate.length > 0;
  }

  const nodes = Array.from(
    document.querySelectorAll(
      '[data-message-author-role="assistant"], [data-content-search-unit-key$=":assistant"]',
    ),
  );
  return nodes.map(readNodeText).filter(isNonEmptyReply);
}
