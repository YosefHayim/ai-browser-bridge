// Runs one Chrome request on the connection the hold already keeps.
// Ask, search, the live thread, plugins, and projects share that connection.

import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import type { HoldCall } from "@/browser/hold-call.ts";
import { askChatGpt, createChatAsk } from "@/chat/ask-chatgpt.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  type ConversationSearchRequest,
  searchConversations,
} from "@/chat/search-conversations.ts";
import { readPageThread } from "@/providers/chatgpt/page-thread.ts";
import { runProjectAction } from "@/providers/chatgpt/project-list.ts";
import { ChatGptProvider } from "@/providers/chatgpt/provider.ts";

export async function runHoldWork(
  browser: AttachedChrome,
  call: HoldCall,
  listener: ReplyListener | undefined,
): Promise<unknown> {
  const provider = new ChatGptProvider();

  if (call.kind == "ask") {
    if (call.ask == null) {
      throw new Error("Chrome hold received an ask without its body.");
    }

    return await askChatGpt(
      { browser, provider, repoRoot: call.ask.repoRoot },
      createChatAsk(
        call.ask.prompt,
        call.ask.limits.conversationId,
        call.ask.limits.startNew,
        call.ask.limits.timeoutMs,
        listener,
      ),
      call.ask.speaker,
      call.ask.target,
    );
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

    return await readPageThread(page);
  }

  if (call.kind == "plugins") {
    await provider.openPluginsPage(page);

    return { opened: true };
  }

  if (call.action == null) {
    throw new Error("Chrome hold received a project action it could not read.");
  }

  return await runProjectAction(page, call.action);
}
