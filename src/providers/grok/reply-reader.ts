// Reads the assistant replies on the Grok page.
// It waits until a new reply stops growing, and ignores turns already on the page.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  readSettledReplies as readSettledPageReplies,
  readUniqueReplies,
  waitForSettledReply,
} from "@/providers/settled-replies.ts";

export async function readReplies(page: ChromeTab): Promise<string[]> {
  return await readUniqueReplies(page, readGrokReplies);
}

export async function readSettledReplies(page: ChromeTab): Promise<string[]> {
  return await readSettledPageReplies(page, readGrokReplies);
}

export async function waitForReply(
  page: ChromeTab,
  previousReplies: readonly string[],
  timeoutMs: number,
  listener?: ReplyListener,
): Promise<string> {
  return await waitForSettledReply(
    page,
    readGrokReplies,
    previousReplies,
    timeoutMs,
    listener,
    "Grok",
  );
}

function readGrokReplies(): string[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const replies: string[] = [];
  const nodes = document.querySelectorAll('[class*="message-bubble"]');
  var reply = "";
  var previousWasSpace = false;
  var marker = "";
  var ancestor: Element | null = null;

  for (const node of nodes) {
    ancestor = node.parentElement;

    if (
      ancestor != null &&
      ancestor.closest('[class*="message-bubble"]') != null
    ) {
      continue;
    }

    marker = `${String(node.className)} ${node.getAttribute("data-testid") ?? ""}`;

    if (marker.toLowerCase().includes("user")) continue;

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
