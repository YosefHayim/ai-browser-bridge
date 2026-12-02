// Reads the assistant replies on the Perplexity page.
// It waits until a new reply stops growing, and ignores turns already on the page.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  readSettledReplies,
  readUniqueReplies,
  waitForSettledReply,
} from "@/providers/settled-replies.ts";

export function getReplies(page: ChromeTab): Promise<string[]> {
  return readUniqueReplies(page, readPerplexityReplies);
}

export function readFinishedReplies(page: ChromeTab): Promise<string[]> {
  return readSettledReplies(page, readPerplexityReplies);
}

export function waitForReply(
  page: ChromeTab,
  previousReplies: readonly string[],
  timeoutMs: number,
  listener?: ReplyListener,
): Promise<string> {
  return waitForSettledReply(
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
  const answerNodes = document.querySelectorAll(".prose");
  var reply = "";
  var wasPreviousSpace = false;
  var ancestor: Element | null = null;

  for (const answerNode of answerNodes) {
    ancestor = answerNode.parentElement;

    if (answerNode.closest("h1") != null) continue;
    if (answerNode.closest('[class*="user-bubble"]') != null) continue;

    if (ancestor != null && ancestor.closest(".prose") != null) continue;

    const spacedReply = answerNode.textContent ?? "";

    reply = "";
    wasPreviousSpace = false;

    for (const character of spacedReply) {
      const isSpace = " \n\r\t\f\v\u00a0".includes(character);

      if (isSpace) {
        wasPreviousSpace = reply.length > 0;
        continue;
      }

      if (wasPreviousSpace) reply += " ";

      wasPreviousSpace = false;
      reply += character;
    }

    const isReplyBlank = reply.length == 0;

    if (isReplyBlank) continue;

    replies.push(reply);
  }

  return replies;
}
