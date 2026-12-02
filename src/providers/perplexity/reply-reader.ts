// Reads the assistant replies on the Perplexity page.
// It waits until a new reply stops growing, and ignores turns already on the page.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  readSettledReplies as readSettledPageReplies,
  readUniqueReplies,
  waitForSettledReply,
} from "@/providers/settled-replies.ts";

export async function readReplies(page: ChromeTab): Promise<string[]> {
  return await readUniqueReplies(page, readPerplexityReplies);
}

export async function readSettledReplies(page: ChromeTab): Promise<string[]> {
  return await readSettledPageReplies(page, readPerplexityReplies);
}

export async function waitForReply(
  page: ChromeTab,
  previousReplies: readonly string[],
  timeoutMs: number,
  listener?: ReplyListener,
): Promise<string> {
  return await waitForSettledReply(
    page,
    readPerplexityReplies,
    previousReplies,
    timeoutMs,
    listener,
    "Perplexity",
  );
}

function readPerplexityReplies(): string[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const replies: string[] = [];
  const nodes = document.querySelectorAll(".prose");
  var reply = "";
  var previousWasSpace = false;
  var ancestor: Element | null = null;

  for (const node of nodes) {
    ancestor = node.parentElement;

    if (node.closest("h1") != null) continue;
    if (node.closest('[class*="user-bubble"]') != null) continue;

    if (ancestor != null && ancestor.closest(".prose") != null) continue;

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
