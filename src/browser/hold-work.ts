// Runs one Chrome request on the connection the hold already keeps.
// Ask, search, the live thread, plugins, and projects share that connection.

import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import type { HoldCall } from "@/browser/hold-call.ts";
import { askChatGpt, createChatAsk } from "@/chat/ask-chatgpt.ts";
import { askSite } from "@/chat/ask-site.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  type ConversationSearchRequest,
  searchConversations,
} from "@/chat/search-conversations.ts";
import { ChatGptProvider } from "@/providers/chatgpt/chatgpt-provider.ts";
import { runProjectAction } from "@/providers/chatgpt/project-list.ts";
import { openNamedSite } from "@/providers/open-site.ts";

export async function runHoldWork(
  browser: AttachedChrome,
  call: HoldCall,
  listener: ReplyListener | undefined,
): Promise<unknown> {
  const provider = openNamedSite(call.address.provider);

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
      return await askSite(
        { browser, provider, repoRoot: call.ask.repoRoot },
        ask,
        call.ask.speaker,
        call.ask.target,
      );
    }

    const chatgpt = new ChatGptProvider();

    return await askChatGpt(
      { browser, provider: chatgpt, repoRoot: call.ask.repoRoot },
      ask,
      call.ask.speaker,
      call.ask.target,
    );
  }

  if (provider.id != "chatgpt" && call.kind == "plugins") {
    throw new Error("Connect stays on ChatGPT.");
  }

  if (provider.id != "chatgpt" && call.kind == "projects") {
    throw new Error("Projects stays on ChatGPT.");
  }

  const page = await browser.findOrOpenPage(provider.homeUrl);

  if (call.kind == "conversations") {
    const search: ConversationSearchRequest = {};

    if (call.query != null) search.query = call.query;

    return await searchConversations({ browser, provider }, search);
  }

  if (call.kind == "thread") {
    if (call.query != null) {
      await provider.openConversation(page, call.query, false);
    }

    return await provider.getThread(page);
  }

  if (call.kind == "plugins") {
    await new ChatGptProvider().openPluginsPage(page);

    return { opened: true };
  }

  if (call.action == null) {
    throw new Error("Chrome hold received a project action it could not read.");
  }

  return await runProjectAction(page, call.action);
}
