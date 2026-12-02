// Reads the assistant replies on the Arena Chat page.
// It waits until a new reply stops growing, and ignores turns already on the page.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  readSettledReplies,
  readUniqueReplies,
  waitForSettledReply,
} from "@/providers/settled-replies.ts";

export function getReplies(page: ChromeTab): Promise<string[]> {
  return readUniqueReplies(page, readArenaReplies);
}

export function readFinishedReplies(page: ChromeTab): Promise<string[]> {
  return readSettledReplies(page, readArenaReplies);
}

export function waitForReply(
  page: ChromeTab,
  previousReplies: readonly string[],
  timeoutMs: number,
  listener?: ReplyListener,
): Promise<string> {
  return waitForSettledReply(
    page,
    readArenaReplies,
    previousReplies,
    timeoutMs,
    listener,
    "Arena",
  );
}

function readArenaReplies(): string[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const replies: string[] = [];
  const nodes = document.querySelectorAll("ol .prose");
  var reply = "";
  var wasPreviousSpace = false;

  for (const node of nodes) {
    if (node.closest(".self-end") != null) continue;
    if (node.closest(".editor-content") != null) continue;
    if (node.closest("[role='dialog']") != null) continue;

    const parent = node.parentElement;

    if (parent != null && parent.closest(".prose") != null) continue;

    const box = node.getBoundingClientRect();

    const isBoxHidden = box.width < 1 || box.height < 1;

    if (isBoxHidden) continue;

    const spacedReply = node.textContent ?? "";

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
