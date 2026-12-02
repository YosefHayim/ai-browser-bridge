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
  const nodes = document.querySelectorAll('[data-testid="assistant-message"]');
  var reply = "";
  var previousWasSpace = false;
  var rawReply = "";
  var childTestId = "";
  var status = "";

  for (const node of nodes) {
    const footer = node.nextElementSibling;

    // The action row arrives when the answer is finished, not while Grok is thinking.
    if (footer == null) continue;
    if (footer.getAttribute("data-testid") != "response-footer-actions") {
      continue;
    }

    rawReply = "";

    // The heading is the speaker name, glued to the answer with no space.
    for (const child of node.children) {
      childTestId = child.getAttribute("data-testid") ?? "";

      if (child.tagName == "H2") continue;
      if (childTestId == "conversation-trace-slot") continue;
      if (childTestId == "response-footer-actions") continue;

      if (rawReply.length > 0) rawReply += "\n";

      rawReply += child.textContent ?? "";
    }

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

    // These labels sit in the answer slot before the words arrive.
    status = reply.toLowerCase();

    while (status.endsWith(".") || status.endsWith("…")) {
      status = status.slice(0, -1);
    }

    if (status == "reconnecting") continue;
    if (status == "thinking") continue;

    replies.push(reply);
  }

  return replies;
}
