// Reads the assistant replies on the Arena Chat page.
// It waits until a new reply stops growing, and ignores turns already on the page.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  getSettledReplies,
  getUniqueReplies,
  waitForSettledReply,
} from "@/providers/chat/settled-replies.ts";

export function getReplies(page: ChromeTab): Promise<string[]> {
  return getUniqueReplies(page, getArenaReplies);
}

export function getFinishedReplies(page: ChromeTab): Promise<string[]> {
  return getSettledReplies(page, getArenaReplies);
}

export function waitForReply(
  page: ChromeTab,
  previousReplies: readonly string[],
  timeoutMs: number,
  listener?: ReplyListener,
): Promise<string> {
  return waitForSettledReply(
    page,
    getArenaReplies,
    previousReplies,
    timeoutMs,
    listener,
    "Arena",
    getArenaFailure,
  );
}

function getArenaFailure(): string | null {
  // Playwright serializes this function into the page, so it stays self-contained.
  // Arena shows a failed answer as a red line above the composer, not as a turn.
  const failureMessage = "Something went wrong while generating the response.";
  const paragraphs = document.querySelectorAll("p");

  for (const paragraph of paragraphs) {
    const paragraphWords = paragraph.textContent ?? "";

    if (paragraphWords.includes(failureMessage)) return paragraphWords.trim();
  }

  return null;
}

function getArenaReplies(): string[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const replies: string[] = [];
  const proseNodes = document.querySelectorAll(".prose");
  var reply = "";
  var wasPreviousSpace = false;

  for (const proseNode of proseNodes) {
    if (proseNode.closest(".self-end") != null) continue;
    if (proseNode.closest(".items-end") != null) continue;
    if (proseNode.closest(".editor-content") != null) continue;
    if (proseNode.closest("[role='dialog']") != null) continue;

    const parent = proseNode.parentElement;

    if (parent != null && parent.closest(".prose") != null) continue;

    const proseBounds = proseNode.getBoundingClientRect();

    const isBoxHidden = proseBounds.width < 1 || proseBounds.height < 1;

    if (isBoxHidden) continue;

    const spacedReply = proseNode.textContent ?? "";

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
    if (reply == "Generating") continue;
    if (reply == "Generating...") continue;
    if (reply == "Generating response") continue;

    replies.push(reply);
  }

  // The chat list is newest-first in the DOM. Callers expect the oldest turn first.
  replies.reverse();

  return replies;
}
