// Picks the chat site a command named.
// An omitted name stays ChatGPT. Projects and connect do not leave ChatGPT.

import { ArenaProvider } from "@/providers/arena/arena-provider.ts";
import type { ChatSite } from "@/providers/chat-site.ts";
import { ChatGptProvider } from "@/providers/chatgpt/chatgpt-provider.ts";
import { ClaudeProvider } from "@/providers/claude/claude-provider.ts";
import { DeepSeekProvider } from "@/providers/deepseek/deepseek-provider.ts";
import { DuckProvider } from "@/providers/duck/duck-provider.ts";
import { GeminiProvider } from "@/providers/gemini/gemini-provider.ts";
import { GrokProvider } from "@/providers/grok/grok-provider.ts";
import { PerplexityProvider } from "@/providers/perplexity/perplexity-provider.ts";

export function openNamedSite(siteName: string | undefined): ChatSite {
  const isChatGptSite =
    siteName == null || siteName.length == 0 || siteName == "chatgpt";

  if (isChatGptSite) {
    return new ChatGptProvider();
  }

  if (siteName == "claude") return new ClaudeProvider();
  if (siteName == "gemini") return new GeminiProvider();
  if (siteName == "grok") return new GrokProvider();
  if (siteName == "perplexity") return new PerplexityProvider();
  if (siteName == "deepseek") return new DeepSeekProvider();
  if (siteName == "duck") return new DuckProvider();
  if (siteName == "arena") return new ArenaProvider();

  throw new Error(
    "Use chatgpt, claude, gemini, grok, perplexity, deepseek, duck, or arena.",
  );
}

export function siteLabel(siteName: string | undefined): string {
  if (siteName == "claude") return "Claude";
  if (siteName == "gemini") return "Gemini";
  if (siteName == "grok") return "Grok";
  if (siteName == "perplexity") return "Perplexity";
  if (siteName == "deepseek") return "DeepSeek";
  if (siteName == "duck") return "Duck.ai";
  if (siteName == "arena") return "Arena";

  return "ChatGPT";
}

export function requireChatGptCommand(
  command: string,
  provider: string | undefined,
): void {
  const isProviderMissing = provider == null || provider.length == 0;

  if (isProviderMissing) return;
  if (provider == "chatgpt") return;

  throw new Error(`${command} stays on ChatGPT.`);
}
