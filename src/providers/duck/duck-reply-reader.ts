// Reads the assistant replies on the Duck.ai page.
// It waits until a new reply stops growing, and ignores turns already on the page.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  getSettledReplies,
  waitForSettledReply,
} from "@/providers/shared/settled-replies.ts";

export const duckStopControl = 'button[aria-label="Stop generating"]';

export function getFinishedReplies(page: ChromeTab): Promise<string[]> {
  return getSettledReplies(page, getDuckReplies);
}

export function waitForReply(
  page: ChromeTab,
  previousReplies: readonly string[],
  timeoutMs: number,
  listener?: ReplyListener,
): Promise<string> {
  return waitForSettledReply(
    page,
    getDuckReplies,
    previousReplies,
    timeoutMs,
    listener,
    "Duck.ai",
    undefined,
    [duckStopControl],
  );
}

function getDuckReplies(): string[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const replies: string[] = [];
  const answerNodes = document.querySelectorAll(
    'div[id*="-assistant-message-"]:not([id^="heading-"]) .space-y-4',
  );
  let reply = "";

  for (const answerNode of answerNodes) {
    const parent = answerNode.parentElement;

    if (parent != null && parent.closest(".space-y-4") != null) {
      continue;
    }

    reply = window.bridgeReadAnswerWords(answerNode);

    const isReplyBlank = reply.length == 0;

    if (isReplyBlank) {
      continue;
    }

    if (reply == "Generating response") {
      continue;
    }

    replies.push(reply);
  }

  return replies;
}
