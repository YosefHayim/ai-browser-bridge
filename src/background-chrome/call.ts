// Describes what a command sends to the open Chrome connection, and what the
// background process runs once it has read that request.

import type { DotQueueAction } from "@/background-chrome/dot/call.ts";
import type { AskTarget } from "@/chat/ask-chatgpt.ts";
import type { ChatDeskAction } from "@/providers/chatgpt/chat-desk.ts";
import type { ProjectAction } from "@/providers/chatgpt/projects/action.ts";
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

export interface AskRequest {
  prompt: string;
  target: AskTarget;
  limits: AskLimits;
}

export interface ChromeAddress {
  cdpUrl?: string;
  debugPort?: number;
  provider?: string;
}

// These calls are sent and run in the same shape.

export interface AskCall {
  kind: "ask";
  address: ChromeAddress;
  ask: AskRequest;
}

export interface ConversationsCall {
  kind: "conversations";
  address: ChromeAddress;
  query?: string;
}

export interface ThreadCall {
  kind: "thread";
  address: ChromeAddress;
  query?: string;
  // Read ChatGPT's saved markdown copy instead of the page.
  readsSavedCopy?: boolean;
}

export interface ProjectsCall {
  kind: "projects";
  address: ChromeAddress;
  action: ProjectAction;
}

export interface DotCall {
  kind: "dot";
  address: ChromeAddress;
  dot: DotQueueAction;
}

// These requests carry the typed words, and the background process reads them
// into a call. A background process that is busy with a Dot task keeps running
// its older code, so the field names of a request stay as they are.

export interface RetryRequest {
  kind: "retry";
  address: ChromeAddress;
  query: string;
  replyTimeoutMs?: number;
}

export interface ReplyStatusRequest {
  kind: "reply-status";
  address: ChromeAddress;
  query: string;
}

export interface ChatDeskRequest {
  kind: "desk";
  address: ChromeAddress;
  deskWords: readonly string[];
  connectorUrl?: string;
}

export interface FlowRequest {
  kind: "flow";
  address: ChromeAddress;
  flowWords: readonly string[];
  filePaths?: readonly string[];
  flowDirectory?: string;
}

export interface DesignRequest {
  kind: "design";
  address: ChromeAddress;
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
  address: ChromeAddress;
  conversationId: string;
  // How long to wait for the new answer.
  replyTimeoutMs?: number;
}

export interface ReplyStatusCall {
  kind: "reply-status";
  address: ChromeAddress;
  conversationId: string;
}

export interface ChatDeskCall {
  kind: "desk";
  address: ChromeAddress;
  deskAction: ChatDeskAction;
  connectorUrl?: string;
}

export interface FlowCall {
  kind: "flow";
  address: ChromeAddress;
  flowAction: FlowAction;
}

export interface DesignCall {
  kind: "design";
  address: ChromeAddress;
  designAction: DesignAction;
}

export type BackgroundChromeRequest =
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

export type BackgroundChromeCall = ChromeCall | DotCall;

export interface BackgroundChromeAnswer {
  startedProcess: boolean;
  unparsedAnswer: unknown;
}
