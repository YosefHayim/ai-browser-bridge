// Describes what a command sends to the open Chrome connection, and what the
// hold runs once it has read that request.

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

// These calls are sent and run in the same shape.

export interface AskCall {
  kind: "ask";
  address: HoldAddress;
  ask: HeldAsk;
}

export interface ConversationsCall {
  kind: "conversations";
  address: HoldAddress;
  query?: string;
}

export interface ThreadCall {
  kind: "thread";
  address: HoldAddress;
  query?: string;
  // Read ChatGPT's saved markdown copy instead of the page.
  readsSavedCopy?: boolean;
}

export interface ProjectsCall {
  kind: "projects";
  address: HoldAddress;
  action: ProjectAction;
}

export interface DotCall {
  kind: "dot";
  address: HoldAddress;
  dot: DotHoldAction;
}

// These requests carry the typed words, and the hold reads them into a call. A
// hold that is busy with a Dot task keeps running its older code, so the field
// names of a request stay as they are.

export interface RetryRequest {
  kind: "retry";
  address: HoldAddress;
  query: string;
  replyTimeoutMs?: number;
}

export interface ReplyStatusRequest {
  kind: "reply-status";
  address: HoldAddress;
  query: string;
}

export interface ChatDeskRequest {
  kind: "desk";
  address: HoldAddress;
  deskWords: readonly string[];
  connectorUrl?: string;
}

export interface FlowRequest {
  kind: "flow";
  address: HoldAddress;
  flowWords: readonly string[];
  filePaths?: readonly string[];
  flowDirectory?: string;
}

export interface DesignRequest {
  kind: "design";
  address: HoldAddress;
  designWords: readonly string[];
  filePaths?: readonly string[];
  designPrompt?: string;
  designEffort?: string;
  designTemplate?: string;
  designConversation?: string;
  designWaitMilliseconds?: number;
}

export interface RetryCall {
  kind: "retry";
  address: HoldAddress;
  conversationId: string;
  // How long to wait for the new answer.
  replyTimeoutMs?: number;
}

export interface ReplyStatusCall {
  kind: "reply-status";
  address: HoldAddress;
  conversationId: string;
}

export interface ChatDeskCall {
  kind: "desk";
  address: HoldAddress;
  deskAction: ChatDeskAction;
  connectorUrl?: string;
}

export interface FlowCall {
  kind: "flow";
  address: HoldAddress;
  flowAction: FlowAction;
}

export interface DesignCall {
  kind: "design";
  address: HoldAddress;
  designAction: DesignAction;
}

export type HoldRequest =
  | AskCall
  | ConversationsCall
  | ThreadCall
  | ProjectsCall
  | DotCall
  | RetryRequest
  | ReplyStatusRequest
  | ChatDeskRequest
  | FlowRequest
  | DesignRequest;

// Every call that needs a Chrome tab. The Dot queue answers its own calls.
export type ChromeCall =
  | AskCall
  | ConversationsCall
  | ThreadCall
  | ProjectsCall
  | RetryCall
  | ReplyStatusCall
  | ChatDeskCall
  | FlowCall
  | DesignCall;

export type HoldCall = ChromeCall | DotCall;

export interface HoldAnswer {
  openedHold: boolean;
  heldMessage: unknown;
}
