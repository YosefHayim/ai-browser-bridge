// Sends one prompt to the open ChatGPT conversation and records both sides as they happen.
// It types only the new instruction, writes that line, waits for the reply, then writes the reply.

import { randomUUID } from "node:crypto";
import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { appendExchange, type ExchangeLine } from "@/exchange-log.ts";
import { findConversationId } from "@/providers/chatgpt/conversations.ts";
import type { ChatGptPage } from "@/providers/chatgpt/provider.ts";
import { readConversationIdFromUrl } from "./remembered-conversation.ts";
import { refuseRepeatedPrompt } from "./repeated-prompt.ts";
import type { ReplyListener } from "./reply-listener.ts";

export interface ChatAsk {
  prompt: string;
  conversationId?: string;
  timeoutMs?: number;
  startNew?: boolean;
  listener?: ReplyListener;
}

export interface ChatAskSetup {
  browser: AttachedChrome;
  provider: ChatGptPage;
  repoRoot: string;
}

export interface ChatReply {
  sessionId: string;
  provider: "chatgpt";
  reply: string;
  conversationUrl: string;
}

export interface AskTarget {
  query?: string;
  model?: string;
  reasoning?: string;
}

export async function askChatGpt(
  askServices: ChatAskSetup,
  askRequest: ChatAsk,
  localClient: string,
  target?: AskTarget,
): Promise<ChatReply> {
  const page = await askServices.browser.findOrOpenPage(
    askServices.provider.homeUrl,
  );

  const startNew = askRequest.startNew == true;
  var conversationId: string | undefined;

  if (startNew == false && askRequest.conversationId != null) {
    conversationId = askRequest.conversationId;

    const idInUrl = readConversationIdFromUrl(conversationId);

    if (idInUrl != null) conversationId = idInUrl;
  }

  if (startNew == false && conversationId == null && target?.query != null) {
    const listed = await askServices.provider.listConversations(page);

    conversationId = findConversationId(listed, target.query);
  }

  await askServices.provider.openConversation(page, conversationId, startNew);
  await chooseComposer(askServices.provider, page, target);

  const pageConversationId = readConversationIdFromUrl(page.url());

  if (pageConversationId != null) conversationId = pageConversationId;

  await refuseRepeatedPrompt(
    askServices.repoRoot,
    conversationId,
    askRequest.prompt,
  );

  const previousReplies = await askServices.provider.readReplies(page);
  const previousReplyCount = previousReplies.length;

  await askServices.provider.sendPrompt(page, askRequest.prompt);

  const turnId = randomUUID();
  var speaker = localClient.trim();

  if (speaker.length == 0) speaker = "local";

  const promptExchange: ExchangeLine = {
    at: new Date().toISOString(),
    turnId,
    from: speaker,
    to: "chatgpt",
    text: askRequest.prompt,
  };

  if (conversationId != null) promptExchange.conversationId = conversationId;

  await appendExchange(askServices.repoRoot, promptExchange);

  var timeoutMs = 300_000;

  if (askRequest.timeoutMs != null) timeoutMs = askRequest.timeoutMs;

  const reply = await askServices.provider.waitForReply(
    page,
    previousReplyCount,
    timeoutMs,
    askRequest.listener,
  );

  const conversationUrl = page.url();
  var settledConversationId = readConversationIdFromUrl(conversationUrl);

  if (settledConversationId == null) settledConversationId = conversationId;

  const replyExchange: ExchangeLine = {
    at: new Date().toISOString(),
    turnId,
    from: "chatgpt",
    to: speaker,
    text: reply,
  };

  if (settledConversationId != null) {
    replyExchange.conversationId = settledConversationId;
  }

  await appendExchange(askServices.repoRoot, replyExchange);

  return {
    sessionId: turnId,
    provider: "chatgpt",
    reply,
    conversationUrl,
  };
}

export function createChatAsk(
  prompt: string,
  conversationId: string | undefined,
  startNew: boolean,
  timeoutMs: number | undefined,
  listener: ReplyListener | undefined,
): ChatAsk {
  const ask: ChatAsk = { prompt, startNew };

  if (conversationId != null) ask.conversationId = conversationId;
  if (timeoutMs != null) ask.timeoutMs = timeoutMs;
  if (listener != null) ask.listener = listener;

  return ask;
}

async function chooseComposer(
  provider: ChatGptPage,
  page: ChromeTab,
  target: AskTarget | undefined,
): Promise<void> {
  if (target == null) return;

  if (target.model != null) {
    await provider.chooseComposerChoice(page, "model", target.model);
  }

  if (target.reasoning != null) {
    await provider.chooseComposerChoice(page, "reasoning", target.reasoning);
  }
}
