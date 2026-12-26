// Runs one Chrome request on the connection the hold already keeps.
// Ask, search, the live thread, and projects share that connection.

import { setTimeout } from "node:timers/promises";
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
import type { HoldCall } from "@/chrome-hold/hold-call.ts";
import { runChatDesk } from "@/providers/chatgpt/chat-desk.ts";
import { unsavedConversationPrefix } from "@/providers/chatgpt/chatgpt-conversations.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { chatgpt } from "@/providers/chatgpt/chatgpt-provider.ts";
import { runProjectAction } from "@/providers/chatgpt/project-list.ts";
import {
  closeFinishedChatTab,
  getReplyStatus,
  isChatGptConversationTab,
} from "@/providers/chatgpt/reply-status.ts";
import { retryFailedReply } from "@/providers/chatgpt/retry-failed-reply.ts";
import {
  findSavedConversationId,
  getSavedThread,
} from "@/providers/chatgpt/saved-conversation.ts";
import { design } from "@/providers/design/design.ts";
import { runDesignAction } from "@/providers/design/design-action.ts";
import { flow } from "@/providers/flow/flow.ts";
import { runFlowAction } from "@/providers/flow/flow-action.ts";
import type { ChatSite } from "@/providers/sites/chat-site.ts";
import { openNamedSite } from "@/providers/sites/open-site.ts";
import {
  setupClaudeConnector,
  setupGrokConnector,
} from "@/providers/sites/site-connector.ts";

export async function runHoldWork(
  browser: AttachedChrome,
  call: HoldCall,
  listener: ReplyListener | undefined,
  pauseSignal?: AbortSignal,
  passTurn?: () => void,
): Promise<unknown> {
  if (call.kind == "flow") {
    if (call.studio == null) {
      throw new Error("Chrome hold received a Flow action it could not read.");
    }

    const page = await browser.findOrOpenMatchingPage(flow.homeUrl);

    return await runFlowAction(page, call.studio);
  }

  if (call.kind == "design") {
    if (call.designAction == null) {
      throw new Error(
        "Chrome hold received a Design action it could not read.",
      );
    }

    const page = await browser.findOrOpenMatchingPage(design.homeUrl);

    return await runDesignAction(page, call.designAction);
  }

  if (call.kind == "dot") {
    throw new Error(
      "The Dot queue answers its own calls. Chrome work never runs one.",
    );
  }

  const provider = openNamedSite(call.address.provider);

  if (call.kind == "desk" && call.desk?.name == "setup-connector") {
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
      return await setupClaudeConnector(
        page,
        call.desk.connectorName,
        call.connectorUrl,
      );
    }

    return await setupGrokConnector(
      page,
      call.desk.connectorName,
      call.connectorUrl,
    );
  }

  if (call.kind == "ask") {
    if (call.ask == null) {
      throw new Error("Chrome hold received an ask without its body.");
    }

    const ask = createChatAsk(
      call.ask.prompt,
      call.ask.limits.conversationId,
      call.ask.limits.startNew,
      call.ask.limits.timeoutMs,
      listener,
    );

    if (provider.id != "chatgpt") {
      if (call.ask.limits.detach == true) {
        throw new Error("--detach stays on ChatGPT.");
      }

      return await askSite({ browser, provider }, ask, call.ask.target);
    }

    if (call.ask.limits.detach == true) {
      return await sendDetachedChatGptPrompt(
        { browser, provider: chatgpt },
        ask,
        call.ask.target,
      );
    }

    if (call.ask.limits.separateTab == true) {
      return await askChatGpt(
        { browser, provider: chatgpt },
        ask,
        call.ask.target,
        passTurn,
      );
    }

    return await askChatGpt(
      { browser, provider: chatgpt },
      ask,
      call.ask.target,
    );
  }

  if (call.kind == "retry") {
    if (provider.id != "chatgpt") {
      throw new Error("Retry stays on ChatGPT.");
    }

    return await retryOpenConversation(browser, call, listener, pauseSignal);
  }

  if (call.kind == "reply-status") {
    if (provider.id != "chatgpt") {
      throw new Error("Wait stays on ChatGPT.");
    }

    const conversationId = call.query;

    if (conversationId == null) {
      throw new Error("Chrome hold received a wait without a conversation id.");
    }

    const replyStatus = await getReplyStatus(browser, conversationId);

    if (replyStatus.kind == "done") {
      await closeFinishedChatTab(browser, conversationId);
    }

    return replyStatus;
  }

  if (provider.id != "chatgpt" && call.kind == "projects") {
    throw new Error("Projects stays on ChatGPT.");
  }

  if (provider.id != "chatgpt" && call.kind == "desk") {
    throw new Error("ChatGPT desk stays on ChatGPT.");
  }

  const page = await browser.findOrOpenPage(provider.homeUrl);

  if (call.kind == "conversations") {
    const search: ConversationSearchRequest = {};

    if (call.query != null) {
      search.query = call.query;
    }

    return await searchConversations({ browser, provider }, search);
  }

  if (call.kind == "thread" && call.readsSavedCopy == true) {
    if (provider.id != "chatgpt") {
      throw new Error("thread --last, --markdown, and --out stay on ChatGPT.");
    }

    return await getChatGptThread(browser, page, call.query);
  }

  if (call.kind == "thread") {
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

  if (call.kind == "desk") {
    if (call.desk == null) {
      throw new Error("Chrome hold received a desk action it could not read.");
    }

    return await runChatDesk(page, call.desk);
  }

  if (call.action == null) {
    throw new Error("Chrome hold received a project action it could not read.");
  }

  return await runProjectAction(page, call.action, pauseSignal);
}

// Retry clicks on the page, so it uses only a tab already showing this exact
// conversation. It never opens one, so a wrong id cannot retry another chat.
async function retryOpenConversation(
  browser: AttachedChrome,
  call: HoldCall,
  listener: ReplyListener | undefined,
  pauseSignal: AbortSignal | undefined,
): Promise<ChatReply> {
  const conversationId = call.query;

  if (conversationId == null) {
    throw new Error("Chrome hold received a retry without a conversation id.");
  }

  const chatTab = await browser.focusOpenPage(
    function isRetriedConversation(tabUrl) {
      return isChatGptConversationTab(tabUrl, conversationId);
    },
  );

  if (chatTab == null) {
    throw new Error(
      "No open tab shows this conversation. Nothing was retried.",
    );
  }

  let replyTimeoutMs = defaultReplyTimeoutMilliseconds;

  if (call.replyTimeoutMs != null) {
    replyTimeoutMs = call.replyTimeoutMs;
  }

  return await retryFailedReply(chatTab, replyTimeoutMs, listener, pauseSignal);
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
