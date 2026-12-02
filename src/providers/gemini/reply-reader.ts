// Reads the assistant replies on the Gemini page.
// It waits until a new reply stops growing, and ignores turns already on the page.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  readSettledReplies,
  readUniqueReplies,
  waitForSettledReply,
} from "@/providers/settled-replies.ts";

export function readReplies(page: ChromeTab): Promise<string[]> {
  return readUniqueReplies(page, readGeminiReplies);
}

export function readFinishedReplies(page: ChromeTab): Promise<string[]> {
  return readSettledReplies(page, readGeminiReplies);
}

export function waitForReply(
  page: ChromeTab,
  previousReplies: readonly string[],
  timeoutMs: number,
  listener?: ReplyListener,
): Promise<string> {
  return waitForSettledReply(
    page,
    readGeminiReplies,
    previousReplies,
    timeoutMs,
    listener,
    "Gemini",
  );
}

function readGeminiReplies(): string[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const replies: string[] = [];
  const userSelector =
    "user-query, .query-text, .user-query, [data-message-author='user']";
  const assistantSelector =
    "model-response, message-content, .model-response-text, .response-content";
  const nodes = document.querySelectorAll(assistantSelector);
  var reply = "";
  var previousWasSpace = false;
  var ancestor: Element | null = null;
  var heading = "gemini said";

  for (const node of nodes) {
    ancestor = node.parentElement;

    if (ancestor != null && ancestor.closest(assistantSelector) != null) {
      continue;
    }

    if (node.closest(userSelector) != null) continue;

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

    // The page joins its speaker label to the answer. "Gemini saidready" becomes "ready".
    if (reply.slice(0, heading.length).toLowerCase() == heading) {
      reply = reply.slice(heading.length);

      if (reply.charAt(0) == " ") reply = reply.slice(1);
    }

    if (reply.length == 0) continue;

    // Search paints this status, then replaces it with the answer.
    if (reply.toLowerCase() == "searching the web") continue;

    replies.push(reply);
  }

  return replies;
}
