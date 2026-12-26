// Picks the chat site a command named.
// An omitted name stays ChatGPT. Projects and connect do not leave ChatGPT.
// Every site is the one instance from its file. A later call returns that same chat.

import { arena } from "@/providers/arena/arena-provider.ts";
import { chatgpt } from "@/providers/chatgpt/chatgpt-provider.ts";
import { claude } from "@/providers/claude/claude.ts";
import { deepseek } from "@/providers/deepseek/deepseek.ts";
import { duck } from "@/providers/duck/duck-provider.ts";
import { gemini } from "@/providers/gemini/gemini.ts";
import { grok } from "@/providers/grok/grok.ts";
import { perplexity } from "@/providers/perplexity/perplexity.ts";
import type { ChatSite } from "@/providers/sites/chat-site.ts";

export function getSiteByName(siteName: string | undefined): ChatSite {
  const isChatGptSite =
    siteName == null || siteName.length == 0 || siteName == "chatgpt";

  if (isChatGptSite) {
    return chatgpt;
  }

  if (siteName == "claude") {
    return claude;
  }

  if (siteName == "gemini") {
    return gemini;
  }

  if (siteName == "grok") {
    return grok;
  }

  if (siteName == "perplexity") {
    return perplexity;
  }

  if (siteName == "deepseek") {
    return deepseek;
  }

  if (siteName == "duck") {
    return duck;
  }

  if (siteName == "arena") {
    return arena;
  }

  throw new Error(
    "Use chatgpt, claude, gemini, grok, perplexity, deepseek, duck, or arena.",
  );
}

export function requireChatGptCommand(
  command: string,
  provider: string | undefined,
): void {
  const isProviderMissing = provider == null || provider.length == 0;

  if (isProviderMissing) {
    return;
  }

  if (provider == "chatgpt") {
    return;
  }

  throw new Error(`${command} stays on ChatGPT.`);
}
