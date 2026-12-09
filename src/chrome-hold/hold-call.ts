// Describes one request sent to the open Chrome connection.
// Ask, search, the live thread, and projects share that connection.

import type { AskTarget } from "@/chat/ask-chatgpt.ts";
import type { DotHoldAction } from "@/chrome-hold/dot-hold-call.ts";
import type { ChatDeskAction } from "@/providers/chatgpt/chat-desk.ts";
import type { ProjectAction } from "@/providers/chatgpt/project-list.ts";
import type { DesignAction } from "@/providers/design/design-action.ts";
import type { FlowAction } from "@/providers/flow/flow-action.ts";

export interface AskLimits {
  startNew: boolean;
  timeoutMs?: number;
  conversationId?: string;
  // Detach only: send the prompt, prove ChatGPT took it, and return at once.
  detach?: boolean;
  // A new ChatGPT ask in its own tab, so other asks can start while it replies.
  separateTab?: boolean;
  cdpUrl?: string;
  debugPort?: number;
}

export interface HeldAsk {
  prompt: string;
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
    | "projects"
    | "desk"
    | "flow"
    | "design"
    | "retry"
    | "reply-status"
    | "dot";
  address: HoldAddress;
  ask?: HeldAsk;
  query?: string;
  // Thread only: read ChatGPT's saved markdown copy instead of the page.
  readsSavedCopy?: boolean;
  // Retry only: how long to wait for the new answer.
  replyTimeoutMs?: number;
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
  dot?: DotHoldAction;
}

export interface HoldAnswer {
  openedHold: boolean;
  heldMessage: unknown;
}
