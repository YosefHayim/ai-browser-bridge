// Picks the chat site a command named.
// An omitted name stays ChatGPT. Projects and connect do not leave ChatGPT.

import type { ChatSite } from "@/providers/chat-site.ts";
import { ChatGptProvider } from "@/providers/chatgpt/provider.ts";
import { ClaudeProvider } from "@/providers/claude/provider.ts";
import { GeminiProvider } from "@/providers/gemini/provider.ts";
import { GrokProvider } from "@/providers/grok/provider.ts";
import { PerplexityProvider } from "@/providers/perplexity/provider.ts";

export function openNamedSite(name: string | undefined): ChatSite {
  if (name == null || name.length == 0 || name == "chatgpt") {
    return new ChatGptProvider();
  }

  if (name == "claude") return new ClaudeProvider();
  if (name == "gemini") return new GeminiProvider();
  if (name == "grok") return new GrokProvider();
  if (name == "perplexity") return new PerplexityProvider();

  throw new Error("Use chatgpt, claude, gemini, grok, or perplexity.");
}

export function siteLabel(name: string | undefined): string {
  if (name == "claude") return "Claude";
  if (name == "gemini") return "Gemini";
  if (name == "grok") return "Grok";
  if (name == "perplexity") return "Perplexity";

  return "ChatGPT";
}

export function requireChatGptCommand(
  command: string,
  provider: string | undefined,
): void {
  if (provider == null || provider.length == 0) return;
  if (provider == "chatgpt") return;

  throw new Error(`${command} stays on ChatGPT.`);
}
