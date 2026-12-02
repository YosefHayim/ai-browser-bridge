// Picks the chat site a command named.
// An omitted name stays ChatGPT. Projects and connect do not leave ChatGPT.

import { ArenaProvider } from "@/providers/arena/provider.ts";
import type { ChatSite } from "@/providers/chat-site.ts";
import { ChatGptProvider } from "@/providers/chatgpt/provider.ts";
import { ClaudeProvider } from "@/providers/claude/provider.ts";
import { DeepSeekProvider } from "@/providers/deepseek/provider.ts";
import { DuckProvider } from "@/providers/duck/provider.ts";
import { GeminiProvider } from "@/providers/gemini/provider.ts";
import { GrokProvider } from "@/providers/grok/provider.ts";
import { PerplexityProvider } from "@/providers/perplexity/provider.ts";

export function openNamedSite(name: string | undefined): ChatSite {
  const isChatGptSite = name == null || name.length == 0 || name == "chatgpt";

  if (isChatGptSite) {
    return new ChatGptProvider();
  }

  if (name == "claude") return new ClaudeProvider();
  if (name == "gemini") return new GeminiProvider();
  if (name == "grok") return new GrokProvider();
  if (name == "perplexity") return new PerplexityProvider();
  if (name == "deepseek") return new DeepSeekProvider();
  if (name == "duck") return new DuckProvider();
  if (name == "arena") return new ArenaProvider();

  throw new Error(
    "Use chatgpt, claude, gemini, grok, perplexity, deepseek, duck, or arena.",
  );
}

export function siteLabel(name: string | undefined): string {
  if (name == "claude") return "Claude";
  if (name == "gemini") return "Gemini";
  if (name == "grok") return "Grok";
  if (name == "perplexity") return "Perplexity";
  if (name == "deepseek") return "DeepSeek";
  if (name == "duck") return "Duck.ai";
  if (name == "arena") return "Arena";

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
