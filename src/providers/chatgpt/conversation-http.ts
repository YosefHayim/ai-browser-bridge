// Reads one ChatGPT conversation through the signed-in page.
// Every caller builds the same API path and turns the same HTTP failures into clear errors.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { getChatGpt, pickHttpKind } from "./chatgpt-api.ts";
import { parseMessageFields } from "./message-fields.ts";

export function getConversationApiPath(conversationId: string): string {
  // encodeURIComponent keeps "." and "..", and the browser would then walk the
  // path up to a different API, so those two are refused here.
  const isDotSegment = conversationId == "." || conversationId == "..";

  if (isDotSegment) {
    throw new Error(`"${conversationId}" is not a conversation id.`);
  }

  return `/backend-api/conversation/${encodeURIComponent(conversationId)}`;
}

export function requireConversationHttp(
  conversationHttp: { status: number },
  action: string,
  conversationId: string,
): void {
  const isMissing = conversationHttp.status == 404;

  if (isMissing) {
    throw new Error(`No conversation ${conversationId}.`);
  }

  const httpKind = pickHttpKind(conversationHttp.status);

  if (httpKind == "rate-limited") {
    throw new Error(`ChatGPT rate-limited the chat ${action} (HTTP 429).`);
  }

  if (httpKind != "ok") {
    throw new Error(
      `ChatGPT chat ${action} failed with HTTP ${conversationHttp.status}.`,
    );
  }
}

export async function getConversationFields(
  page: ChromeTab,
  conversationId: string,
  action: string,
): Promise<Record<string, unknown>> {
  const apiPath = getConversationApiPath(conversationId);
  const conversationHttp = await getChatGpt(page, apiPath);

  requireConversationHttp(conversationHttp, action, conversationId);

  return parseMessageFields(conversationHttp.bodyText, "ChatGPT chat");
}
