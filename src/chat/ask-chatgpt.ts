// Sends one prompt to the open ChatGPT conversation and returns the reply.
// It types only the new instruction, then waits for the reply on the page.

import { setTimeout } from "node:timers/promises";
import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { attachAskFile } from "@/providers/chatgpt/attach-file.ts";
import { chooseAskTools } from "@/providers/chatgpt/chatgpt-composer-tools.ts";
import {
  findConversationId,
  parseExactConversationId,
  unsavedConversationPrefix,
} from "@/providers/chatgpt/chatgpt-conversations.ts";
import type { ChatGptPage } from "@/providers/chatgpt/chatgpt-provider.ts";
import {
  countLargeImages,
  defaultImageReplyTimeoutMilliseconds,
  waitForImageReply,
} from "@/providers/shared/large-image.ts";
import { parseConversationIdFromUrl } from "./remembered-conversation.ts";
import { refuseRepeatedPrompt } from "./repeated-prompt.ts";
import type { ReplyListener } from "./reply-listener.ts";
import { requirePromptOnPage } from "./shown-prompt.ts";

// How long ask and retry wait for ChatGPT's answer when no timeout is given.
export const defaultReplyTimeoutMilliseconds = 300_000;
// How long a send waits for ChatGPT to name a new chat in the address.
const conversationIdWaitMilliseconds = 30_000;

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
}

export interface ChatReply {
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
  // Dot only: the suggested reply chips under its answer.
  choices?: string[];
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

// The tab ready for a prompt: the right conversation, model, tools and files.
export interface ReadyAskTab {
  page: ChromeTab;
  conversationId?: string;
}

export async function askChatGpt(
  askServices: ChatAskSetup,
  askRequest: ChatAsk,
  target?: AskTarget,
  passTurn?: () => void,
): Promise<ChatReply> {
  const startNew = askRequest.startNew == true;
  // passTurn comes only with an ask in its own tab.
  const usesSeparateTab = passTurn != null;
  const readyTab = await openReadyAskTab(
    askServices,
    askRequest,
    target,
    usesSeparateTab,
  );
  const page = readyTab.page;

  const previousReplies = await askServices.provider.getReplies(page);
  let imagesBefore = 0;

  if (target?.tools?.image) {
    imagesBefore = await countLargeImages(page);
  }

  await askServices.provider.sendPrompt(page, askRequest.prompt);

  // A tab whose address names its chat is one no later call takes, so the
  // next call for ChatGPT may start while this reply comes in.
  if (passTurn != null) {
    await waitForConversationId(page);
    passTurn();
  }

  let timeoutMs = defaultReplyTimeoutMilliseconds;

  if (target?.tools?.image) {
    timeoutMs = defaultImageReplyTimeoutMilliseconds;
  }

  if (askRequest.timeoutMs != null) {
    timeoutMs = askRequest.timeoutMs;
  }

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

  if (startNew) {
    await requirePromptOnPage(askServices.provider, page, askRequest.prompt);
  }

  // No later command reuses a separate tab, so it closes once its reply is read.
  if (usesSeparateTab) {
    await page.close();
  }

  return {
    provider: "chatgpt",
    reply,
    conversationUrl,
  };
}

// A new chat gets its id in the address only after ChatGPT takes the prompt.
// ChatGPT first shows a made-up "local-chatgpt:" id, then its saved id. Only
// the saved id can be opened or read again later, so the wait keeps going.
export async function waitForConversationId(page: ChromeTab): Promise<string> {
  const deadline = Date.now() + conversationIdWaitMilliseconds;

  while (Date.now() < deadline) {
    const conversationId = parseConversationIdFromUrl(page.url());
    const hasSavedConversationId =
      conversationId != null &&
      conversationId.startsWith(unsavedConversationPrefix) == false;

    if (hasSavedConversationId) {
      return conversationId;
    }

    await setTimeout(500);
  }

  throw new Error(
    "Sent the prompt, but ChatGPT did not open a conversation for it. Check the ChatGPT tab.",
  );
}

// Opens the conversation and sets the composer up, without sending anything.
// A separate tab is one no later command reuses, so a reply can keep going there.
export async function openReadyAskTab(
  askServices: ChatAskSetup,
  askRequest: ChatAsk,
  target: AskTarget | undefined,
  usesSeparateTab: boolean,
): Promise<ReadyAskTab> {
  const startNew = askRequest.startNew == true;
  const homeUrl = askServices.provider.homeUrl;
  let page: ChromeTab;

  // A new ask gets its own tab, so an open conversation is not where the prompt lands.
  if (usesSeparateTab) {
    page = await askServices.browser.openSeparatePage(homeUrl);
  } else if (startNew) {
    page = await askServices.browser.openPage(homeUrl);
  } else {
    page = await askServices.browser.findOrOpenPage(homeUrl);
  }

  let conversationId: string | undefined;

  if (startNew == false && askRequest.conversationId != null) {
    conversationId = askRequest.conversationId;

    const idInUrl = parseConversationIdFromUrl(conversationId);

    if (idInUrl != null) {
      conversationId = idInUrl;
    }
  }

  if (startNew == false && conversationId == null && target?.query != null) {
    conversationId = parseExactConversationId(target.query);

    if (conversationId == null) {
      const listed = await askServices.provider.listConversations(page);

      conversationId = findConversationId(listed, target.query);
    }
  }

  await askServices.provider.openConversation(page, conversationId, startNew);
  await chooseComposer(askServices.provider, page, target);

  if (startNew) {
    await requireBlankChat(askServices.provider, page);
  }

  const pageConversationId = parseConversationIdFromUrl(page.url());

  if (pageConversationId != null) {
    conversationId = pageConversationId;
  }

  const hasOpenConversation = conversationId != null;

  if (hasOpenConversation) {
    const openTurns = await askServices.provider.getThread(page);

    refuseRepeatedPrompt(askRequest.prompt, openTurns);
  }

  await chooseAskTools(page, target?.tools);

  const filePaths = target?.tools?.filePaths;

  if (filePaths != null && filePaths.length > 0) {
    await attachAskFile(page, filePaths);
  }

  if (startNew) {
    await requireBlankChat(askServices.provider, page);
  }

  // Stop the reply already on the open page. --stop does not send a prompt by itself.
  if (target?.stop == true) {
    await askServices.provider.stopReply(page);
  }

  const readyTab: ReadyAskTab = { page };

  if (conversationId != null) {
    readyTab.conversationId = conversationId;
  }

  return readyTab;
}

export function createChatAsk(
  prompt: string,
  conversationId: string | undefined,
  startNew: boolean,
  timeoutMs: number | undefined,
  listener: ReplyListener | undefined,
): ChatAsk {
  const ask: ChatAsk = { prompt, startNew };

  if (conversationId != null) {
    ask.conversationId = conversationId;
  }

  if (timeoutMs != null) {
    ask.timeoutMs = timeoutMs;
  }

  if (listener != null) {
    ask.listener = listener;
  }

  return ask;
}

async function requireBlankChat(
  provider: ChatGptPage,
  page: ChromeTab,
): Promise<void> {
  const conversationId = parseConversationIdFromUrl(page.url());

  if (conversationId != null) {
    throw new Error(
      "New chat stayed on an existing conversation. Nothing was sent.",
    );
  }

  const turns = await provider.getThread(page);

  for (const turn of turns) {
    if (turn.speaker != "You") {
      continue;
    }

    throw new Error(
      "New chat stayed on an existing conversation. Nothing was sent.",
    );
  }
}

async function chooseComposer(
  provider: ChatGptPage,
  page: ChromeTab,
  target: AskTarget | undefined,
): Promise<void> {
  if (target == null) {
    return;
  }

  if (target.model != null) {
    await provider.chooseModel(page, target.model);
  }

  if (target.reasoning != null) {
    await provider.chooseComposerChoice(page, "reasoning", target.reasoning);
  }
}
