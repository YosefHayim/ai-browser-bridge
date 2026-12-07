// Sends one prompt to the open ChatGPT conversation and records both sides as they happen.
// It types only the new instruction, writes that line, waits for the reply, then writes the reply.

import { randomUUID } from "node:crypto";
import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { appendExchange, type ExchangeLine } from "@/chat/exchange-log.ts";
import { attachAskFile } from "@/providers/chatgpt/attach-file.ts";
import { chooseAskTools } from "@/providers/chatgpt/chatgpt-composer-tools.ts";
import { findConversationId } from "@/providers/chatgpt/chatgpt-conversations.ts";
import { getPageThread } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import type { ChatGptPage } from "@/providers/chatgpt/chatgpt-provider.ts";
import {
  countLargeImages,
  waitForImageReply,
} from "@/providers/shared-page/large-image.ts";
import { pickConversationIdFromUrl } from "./remembered-conversation.ts";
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
  provider:
    | "chatgpt"
    | "claude"
    | "gemini"
    | "grok"
    | "perplexity"
    | "deepseek"
    | "duck"
    | "arena";
  reply: string;
  conversationUrl: string;
}

export interface AskTools {
  filePaths?: readonly string[];
  search: boolean;
  image: boolean;
  research: boolean;
}

export interface AskTarget {
  query?: string;
  model?: string;
  reasoning?: string;
  stop?: boolean;
  mode?: string;
  tools?: AskTools;
}

export async function askChatGpt(
  askServices: ChatAskSetup,
  askRequest: ChatAsk,
  localClient: string,
  target?: AskTarget,
): Promise<ChatReply> {
  const startNew = askRequest.startNew == true;
  const homeUrl = askServices.provider.homeUrl;
  var page: ChromeTab;

  // A new ask gets its own tab, so an open conversation is not where the prompt lands.
  if (startNew) {
    page = await askServices.browser.openPage(homeUrl);
  } else {
    page = await askServices.browser.findOrOpenPage(homeUrl);
  }

  var conversationId: string | undefined;

  if (startNew == false && askRequest.conversationId != null) {
    conversationId = askRequest.conversationId;

    const idInUrl = pickConversationIdFromUrl(conversationId);

    if (idInUrl != null) conversationId = idInUrl;
  }

  if (startNew == false && conversationId == null && target?.query != null) {
    const listed = await askServices.provider.listConversations(page);

    conversationId = findConversationId(listed, target.query);
  }

  await askServices.provider.openConversation(page, conversationId, startNew);
  await chooseComposer(askServices.provider, page, target);

  if (startNew) await requireBlankChat(page);

  const pageConversationId = pickConversationIdFromUrl(page.url());

  if (pageConversationId != null) conversationId = pageConversationId;

  await refuseRepeatedPrompt(
    askServices.repoRoot,
    conversationId,
    askRequest.prompt,
  );
  await chooseAskTools(page, target?.tools);

  const filePaths = target?.tools?.filePaths;

  if (filePaths != null && filePaths.length > 0) {
    await attachAskFile(page, filePaths);
  }

  if (startNew) await requireBlankChat(page);

  // Stop the reply already on the open page. --stop does not send a prompt by itself.
  if (target?.stop == true) {
    await askServices.provider.stopReply(page);
  }

  const previousReplies = await askServices.provider.getReplies(page);
  let imagesBefore = 0;

  if (target?.tools?.image) imagesBefore = await countLargeImages(page);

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

  let reply = "";

  if (target?.tools?.image) {
    reply = await waitForImageReply(
      page,
      askServices.provider,
      previousReplies,
      imagesBefore,
      timeoutMs,
    );
  } else {
    reply = await askServices.provider.waitForReply(
      page,
      previousReplies,
      timeoutMs,
      askRequest.listener,
    );
  }

  const conversationUrl = page.url();

  if (startNew) await requirePromptOnPage(page, askRequest.prompt);

  var settledConversationId = pickConversationIdFromUrl(conversationUrl);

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

async function requireBlankChat(page: ChromeTab): Promise<void> {
  const conversationId = pickConversationIdFromUrl(page.url());

  if (conversationId != null) {
    throw new Error(
      "New chat stayed on an existing conversation. Nothing was sent.",
    );
  }

  const turns = await getPageThread(page);

  for (const turn of turns) {
    if (turn.speaker != "You") continue;

    throw new Error(
      "New chat stayed on an existing conversation. Nothing was sent.",
    );
  }
}

async function requirePromptOnPage(
  page: ChromeTab,
  prompt: string,
): Promise<void> {
  const turns = await getPageThread(page);

  for (const turn of turns) {
    if (turn.speaker != "You") continue;
    if (turn.text.includes(prompt) == false) continue;

    return;
  }

  throw new Error(
    "This reply is from another conversation. Nothing was accepted.",
  );
}

async function chooseComposer(
  provider: ChatGptPage,
  page: ChromeTab,
  target: AskTarget | undefined,
): Promise<void> {
  if (target == null) return;

  if (target.model != null) {
    await provider.chooseModel(page, target.model);
  }

  if (target.reasoning != null) {
    await provider.chooseComposerChoice(page, "reasoning", target.reasoning);
  }
}
