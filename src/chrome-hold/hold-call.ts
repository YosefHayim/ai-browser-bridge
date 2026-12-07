// Describes one request sent to the open Chrome connection.
// Ask, search, the live thread, plugins, and projects share that connection.

import type { AskTarget } from "@/chat/ask-chatgpt.ts";
import type { ChatDeskAction } from "@/providers/chatgpt/chat-desk.ts";
import type { ProjectAction } from "@/providers/chatgpt/project-list.ts";
import type { DesignAction } from "@/providers/design/design-action.ts";
import type { FlowAction } from "@/providers/flow/flow-action.ts";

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
  kind:
    | "ask"
    | "conversations"
    | "thread"
    | "plugins"
    | "projects"
    | "desk"
    | "flow"
    | "design";
  address: HoldAddress;
  ask?: HeldAsk;
  query?: string;
  action?: ProjectAction;
  deskWords?: readonly string[];
  flowWords?: readonly string[];
  designWords?: readonly string[];
  filePaths?: readonly string[];
  designPrompt?: string;
  designEffort?: string;
  designTemplate?: string;
  designConversation?: string;
  designWaitMilliseconds?: number;
  connectorUrl?: string;
  flowDirectory?: string;
  desk?: ChatDeskAction;
  studio?: FlowAction;
  designAction?: DesignAction;
}

export interface HoldAnswer {
  openedHold: boolean;
  heldMessage: unknown;
}
