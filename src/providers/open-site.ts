// Picks the chat site a command named.
// An omitted name stays ChatGPT. Projects and connect do not leave ChatGPT.

import type { ChatSite } from "@/providers/chat-site.ts";
import { ChatGptProvider } from "@/providers/chatgpt/provider.ts";
import { ClaudeProvider } from "@/providers/claude/provider.ts";

export function openNamedSite(name: string | undefined): ChatSite {
  if (name == null || name.length == 0 || name == "chatgpt") {
    return new ChatGptProvider();
  }

  if (name == "claude") return new ClaudeProvider();

  throw new Error("Use chatgpt or claude.");
}

export function requireChatGptCommand(
  command: string,
  provider: string | undefined,
): void {
  if (provider == null || provider.length == 0) return;
  if (provider == "chatgpt") return;

  throw new Error(`${command} stays on ChatGPT.`);
}
