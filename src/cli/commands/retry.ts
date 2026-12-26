// Runs the retry command: clicks ChatGPT's Retry button on a failed reply and
// prints the new answer the same way ask does.

import type { RetryRequest } from "@/background-chrome/call.ts";
import { pickChromeAddress } from "@/background-chrome/chrome-address.ts";
import { retryInBackgroundChrome } from "@/background-chrome/send-call.ts";
import { pickConversationIdFromUrl } from "@/chat/remembered-conversation.ts";
import { getSettings } from "@/cli/settings.ts";
import { isExactConversationId } from "@/providers/chatgpt/chatgpt-conversations.ts";
import { requireChatGptCommand } from "@/providers/sites/site-by-name.ts";
import type { CliOptionValues } from "../parse-args.ts";
import { WaitingDots } from "../waiting-dots.ts";
import { pickTimeout } from "./ask/timeout.ts";

export async function runRetry(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  requireChatGptCommand("retry", flags.provider);

  const conversationId = pickExactConversationId("retry", positionals);
  const timeoutMs = pickTimeout(flags.timeout);
  const settings = await getSettings(flags);
  const call: RetryRequest = {
    kind: "retry",
    address: pickChromeAddress(settings, "chatgpt"),
    query: conversationId,
  };

  if (timeoutMs != null) {
    call.replyTimeoutMs = timeoutMs;
  }

  const waitingDots = new WaitingDots();

  waitingDots.start();

  try {
    const chromeAnswer = await retryInBackgroundChrome(call);

    console.log(JSON.stringify(chromeAnswer.reply, null, 2));
  } finally {
    waitingDots.stop();
  }
}

// Takes the id or the conversation address. A title is refused, because retry
// and wait must reach exactly one conversation, never the best title match.
export function pickExactConversationId(
  command: "retry" | "wait",
  positionals: readonly string[],
): string {
  const typedConversation = positionals[0]?.trim();
  const hasOneConversation =
    positionals.length == 1 &&
    typedConversation != null &&
    typedConversation.length > 0;

  if (hasOneConversation == false) {
    throw new Error(
      `Pass one conversation id or address: bridge ${command} <id>.`,
    );
  }

  let conversationId = typedConversation;
  const idInUrl = pickConversationIdFromUrl(typedConversation);

  if (idInUrl != null) {
    conversationId = idInUrl;
  }

  if (isExactConversationId(conversationId) == false) {
    throw new Error(
      "Pass the whole ChatGPT conversation id or its address, not a title.",
    );
  }

  return conversationId;
}
