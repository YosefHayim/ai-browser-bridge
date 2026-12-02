// Reads the assistant replies on the Duck.ai page.
// It waits until a new reply stops growing, and ignores turns already on the page.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  readSettledReplies,
  readUniqueReplies,
  waitForSettledReply,
} from "@/providers/settled-replies.ts";

export function getReplies(page: ChromeTab): Promise<string[]> {
  return readUniqueReplies(page, readDuckReplies);
}

export function readFinishedReplies(page: ChromeTab): Promise<string[]> {
  return readSettledReplies(page, readDuckReplies);
}

export function waitForReply(
  page: ChromeTab,
  previousReplies: readonly string[],
  timeoutMs: number,
  listener?: ReplyListener,
): Promise<string> {
  return waitForSettledReply(
    page,
    readDuckReplies,
    previousReplies,
    timeoutMs,
    listener,
    "Duck.ai",
  );
}

function readDuckReplies(): string[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const replies: string[] = [];
  const answerNodes = document.querySelectorAll(
    'div[id*="-assistant-message-"]:not([id^="heading-"]) .space-y-4',
  );
  var reply = "";
  var wasPreviousSpace = false;

  for (const answerNode of answerNodes) {
    const parent = answerNode.parentElement;

    if (parent != null && parent.closest(".space-y-4") != null) continue;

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
    if (reply == "Generating response") continue;

    replies.push(reply);
  }

  return replies;
}
