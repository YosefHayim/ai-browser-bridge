// Reads the assistant replies on the Gemini page.
// It waits until a new reply stops growing, and ignores turns already on the page.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  readSettledReplies,
  readUniqueReplies,
  waitForSettledReply,
} from "@/providers/settled-replies.ts";

export function getReplies(page: ChromeTab): Promise<string[]> {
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
  const answerNodes = document.querySelectorAll(assistantSelector);
  var reply = "";
  var wasPreviousSpace = false;
  var ancestor: Element | null = null;
  var heading = "gemini said";

  for (const answerNode of answerNodes) {
    ancestor = answerNode.parentElement;

    if (ancestor != null && ancestor.closest(assistantSelector) != null) {
      continue;
    }

    if (answerNode.closest(userSelector) != null) continue;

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

    // The page joins its speaker label to the answer. "Gemini saidready" becomes "ready".
    const isHeadingPrefix =
      reply.slice(0, heading.length).toLowerCase() == heading;

    if (isHeadingPrefix) {
      reply = reply.slice(heading.length);

      if (reply.charAt(0) == " ") reply = reply.slice(1);
    }

    const isReplyBlank = reply.length == 0;

    if (isReplyBlank) continue;

    // Search paints this status, then replaces it with the answer.
    if (reply.toLowerCase() == "searching the web") continue;

    replies.push(reply);
  }

  return replies;
}
