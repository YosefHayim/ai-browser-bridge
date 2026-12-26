// Runs one Chrome request on the connection the background process already
// keeps. Each kind of call has its own function, and all of them share that
// connection.

import { setTimeout } from "node:timers/promises";
import type {
  AskCall,
  ChatActionCall,
  ChromeCall,
  ConversationsCall,
  DesignCall,
  FlowCall,
  ProjectsCall,
  ReplyStatusCall,
  RetryCall,
  ThreadCall,
} from "@/background-chrome/call.ts";
import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  askChatGpt,
  type ChatReply,
  createChatAsk,
  defaultReplyTimeoutMilliseconds,
} from "@/chat/ask-chatgpt.ts";
import { askSite } from "@/chat/ask-site.ts";
import { findAskedConversationId } from "@/chat/asked-conversation.ts";
import { sendDetachedChatGptPrompt } from "@/chat/detached-ask-chatgpt.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  type ConversationSearchRequest,
  searchConversations,
} from "@/chat/search-conversations.ts";
import { runChatAction } from "@/providers/chatgpt/chat-actions.ts";
import { unsavedConversationPrefix } from "@/providers/chatgpt/chatgpt-conversations.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { chatgpt } from "@/providers/chatgpt/chatgpt-provider.ts";
import { runProjectAction } from "@/providers/chatgpt/projects/run-action.ts";
import {
  closeFinishedChatTab,
  getReplyStatus,
  isChatGptConversationTab,
} from "@/providers/chatgpt/reply-status.ts";
import { retryFailedReply } from "@/providers/chatgpt/retry-failed-reply.ts";
import { findSavedConversationId } from "@/providers/chatgpt/saved-conversation/find-by-prompt.ts";
import { getSavedThread } from "@/providers/chatgpt/saved-conversation/turns.ts";
import { runDesignAction } from "@/providers/design/run-action.ts";
import { flow } from "@/providers/flow/flow.ts";
import { runFlowAction } from "@/providers/flow/run-action.ts";
import type { ChatSite } from "@/providers/sites/chat-site.ts";
import { getSiteByName } from "@/providers/sites/site-by-name.ts";
import {
  setupClaudeConnector,
  setupGrokConnector,
} from "@/providers/sites/site-connector.ts";

export interface CallOptions {
  // Hears each newer reply while the work is still waiting.
  listener?: ReplyListener | undefined;
  // Fires when the command quits, so work that can stop between steps does.
  pauseSignal?: AbortSignal | undefined;
  // Lets the next call of this site start before this one ends.
  passTurn?: () => void;
}

export async function runBackgroundChromeCall(
  browser: AttachedChrome,
  call: ChromeCall,
  options: CallOptions = {},
): Promise<unknown> {
  switch (call.kind) {
    case "ask":
      return await sendAsk(browser, call, options);
    case "conversations":
      return await findConversations(browser, call);
    case "thread":
      return await readThread(browser, call);
    case "retry":
      return await retryOpenConversation(browser, call, options);
    case "reply-status":
      return await readReplyStatusAndCloseDoneTab(browser, call);
    case "projects":
      return await runProjectsCall(browser, call, options);
    case "desk":
      return await runChatActionCall(browser, call);
    case "flow":
      return await runFlowCall(browser, call);
    case "design":
      return await runDesignCall(browser, call);
  }
}

async function sendAsk(
  browser: AttachedChrome,
  call: AskCall,
  options: CallOptions,
): Promise<unknown> {
  const provider = getSiteByName(call.address.provider);
  const { prompt, target, limits } = call.ask;
  const ask = createChatAsk(
    prompt,
    limits.conversationId,
    limits.startNew,
    limits.timeoutMs,
    options.listener,
  );

  if (provider.id != "chatgpt") {
    if (limits.detach == true) {
      throw new Error("--detach stays on ChatGPT.");
    }

    return await askSite({ browser, provider }, ask, target);
  }

  const askServices = { browser, provider: chatgpt };

  if (limits.detach == true) {
    return await sendDetachedChatGptPrompt(askServices, ask, target);
  }

  if (limits.separateTab == true) {
    return await askChatGpt(askServices, ask, target, options.passTurn);
  }

  return await askChatGpt(askServices, ask, target);
}

async function findConversations(
  browser: AttachedChrome,
  call: ConversationsCall,
): Promise<unknown> {
  const provider = getSiteByName(call.address.provider);
  const search: ConversationSearchRequest = {};

  if (call.query != null) {
    search.query = call.query;
  }

  return await searchConversations({ browser, provider }, search);
}

async function readThread(
  browser: AttachedChrome,
  call: ThreadCall,
): Promise<PageTurn[]> {
  const provider = getSiteByName(call.address.provider);
  const page = await browser.findOrOpenPage(provider.homeUrl);

  if (call.readsSavedCopy == true) {
    if (provider.id != "chatgpt") {
      throw new Error("thread --last, --markdown, and --out stay on ChatGPT.");
    }

    return await getChatGptThread(browser, page, call.query);
  }

  if (call.query != null) {
    const conversationId = await findAskedConversationId(
      provider,
      page,
      call.query,
    );

    await provider.openConversation(page, conversationId, false);
  }

  return await waitForOpenedThread(provider, page);
}

// ChatGPT has no saved copy of a chat it has not saved yet, so that chat is
// read from its own open tab. A saved chat is read from the saved copy.
async function getChatGptThread(
  browser: AttachedChrome,
  page: ChromeTab,
  query: string | undefined,
): Promise<PageTurn[]> {
  const conversationId = await findSavedConversationId(page, query);
  const isUnsavedConversation = conversationId.startsWith(
    unsavedConversationPrefix,
  );
  const chatTab = await browser.findOpenPage(function isThreadChatTab(tabUrl) {
    return isChatGptConversationTab(tabUrl, conversationId);
  });

  if (isUnsavedConversation == false) {
    return await getSavedThread(page, conversationId, chatTab);
  }

  if (chatTab == null) {
    throw new Error(
      "No open tab shows this conversation, and ChatGPT has not saved it yet.",
    );
  }

  return await chatgpt.getThread(chatTab);
}

async function waitForOpenedThread(
  provider: ChatSite,
  page: ChromeTab,
): Promise<PageTurn[]> {
  // The conversation shell loads before the turns are painted.
  const deadline = Date.now() + 8_000;
  let turns = await provider.getThread(page);

  while (turns.length == 0 && Date.now() < deadline) {
    await setTimeout(250);
    turns = await provider.getThread(page);
  }

  return turns;
}

// Retry clicks on the page, so it uses only a tab already showing this exact
// conversation. It never opens one, so a wrong id cannot retry another chat.
async function retryOpenConversation(
  browser: AttachedChrome,
  call: RetryCall,
  options: CallOptions,
): Promise<ChatReply> {
  const provider = getSiteByName(call.address.provider);

  if (provider.id != "chatgpt") {
    throw new Error("Retry stays on ChatGPT.");
  }

  const chatTab = await browser.focusOpenPage(
    function isRetriedConversation(tabUrl) {
      return isChatGptConversationTab(tabUrl, call.conversationId);
    },
  );

  if (chatTab == null) {
    throw new Error(
      "No open tab shows this conversation. Nothing was retried.",
    );
  }

  return await retryFailedReply(
    chatTab,
    call.replyTimeoutMs ?? defaultReplyTimeoutMilliseconds,
    options.listener,
    options.pauseSignal,
  );
}

async function readReplyStatusAndCloseDoneTab(
  browser: AttachedChrome,
  call: ReplyStatusCall,
): Promise<unknown> {
  const provider = getSiteByName(call.address.provider);

  if (provider.id != "chatgpt") {
    throw new Error("Wait stays on ChatGPT.");
  }

  const replyStatus = await getReplyStatus(browser, call.conversationId);

  if (replyStatus.kind == "done") {
    await closeFinishedChatTab(browser, call.conversationId);
  }

  return replyStatus;
}

async function runProjectsCall(
  browser: AttachedChrome,
  call: ProjectsCall,
  options: CallOptions,
): Promise<unknown> {
  const provider = getSiteByName(call.address.provider);

  if (provider.id != "chatgpt") {
    throw new Error("Projects stays on ChatGPT.");
  }

  const page = await browser.findOrOpenPage(provider.homeUrl);

  return await runProjectAction(page, call.action, options.pauseSignal);
}

async function runChatActionCall(
  browser: AttachedChrome,
  call: ChatActionCall,
): Promise<unknown> {
  if (call.deskAction.name == "setup-connector") {
    return await addSiteConnector(browser, call, call.deskAction.connectorName);
  }

  const provider = getSiteByName(call.address.provider);

  if (provider.id != "chatgpt") {
    throw new Error("ChatGPT desk stays on ChatGPT.");
  }

  const page = await browser.findOrOpenPage(provider.homeUrl);

  return await runChatAction(page, call.deskAction);
}

async function addSiteConnector(
  browser: AttachedChrome,
  call: ChatActionCall,
  connectorName: string,
): Promise<unknown> {
  const provider = getSiteByName(call.address.provider);

  if (provider.id != "claude" && provider.id != "grok") {
    throw new Error(
      "Pass --provider claude or --provider grok to add a connector.",
    );
  }

  if (call.connectorUrl == null || call.connectorUrl.length == 0) {
    throw new Error("Pass the connector address.");
  }

  const page = await browser.findOrOpenPage(provider.homeUrl);

  if (provider.id == "claude") {
    return await setupClaudeConnector(page, connectorName, call.connectorUrl);
  }

  return await setupGrokConnector(page, connectorName, call.connectorUrl);
}

async function runFlowCall(
  browser: AttachedChrome,
  call: FlowCall,
): Promise<unknown> {
  const page = await browser.findOrOpenMatchingPage(flow.homeUrl);

  return await runFlowAction(page, call.flowAction);
}

async function runDesignCall(
  browser: AttachedChrome,
  call: DesignCall,
): Promise<unknown> {
  return await runDesignAction(browser, call.designAction);
}
