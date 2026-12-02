// Describes one request sent to the open Chrome connection.
// Ask, search, the live thread, plugins, and projects share that connection.

import type { AskTarget } from "@/chat/ask-chatgpt.ts";
import type { ProjectAction } from "@/providers/chatgpt/project-list.ts";

export interface AskLimits {
  startNew: boolean;
  timeoutMs?: number;
  conversationId?: string;
  cdpUrl?: string;
  debugPort?: number;
}

export interface HeldAsk {
  repoRoot: string;
  prompt: string;
  speaker: string;
  target: AskTarget;
  limits: AskLimits;
}

export interface HoldAddress {
  cdpUrl?: string;
  debugPort?: number;
  provider?: string;
}

export interface HoldCall {
  kind: "ask" | "conversations" | "thread" | "plugins" | "projects";
  address: HoldAddress;
  ask?: HeldAsk;
  query?: string;
  action?: ProjectAction;
}

export interface HoldAnswer {
  openedHold: boolean;
  heldMessage: unknown;
}
