// Serves ask and search to a local coding agent over stdio MCP.
// Each ask continues the remembered ChatGPT conversation and records who sent it.

import {
  type CallToolResult,
  CLIENT_INFO_META_KEY,
  McpServer,
} from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import {
  type AttachedChrome,
  PlaywrightChromeController,
} from "@/browser/attach-chrome.ts";
import {
  type AskTarget,
  askChatGpt,
  createChatAsk,
} from "@/chat/ask-chatgpt.ts";
import { readProgressToken } from "@/chat/growing-reply.ts";
import {
  type RememberedConversation,
  rememberConversation,
} from "@/chat/remembered-conversation.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import {
  type ConversationSearchRequest,
  searchConversations,
} from "@/chat/search-conversations.ts";
import {
  type ChatGptPage,
  ChatGptProvider,
} from "@/providers/chatgpt/provider.ts";
import { findRepoRoot } from "@/settings.ts";
import {
  readArgumentRecord,
  readOptionalBoolean,
  readOptionalPositiveInteger,
  readOptionalString,
  readRequiredString,
} from "./check-arguments.ts";
import { McpReplyProgress } from "./reply-progress.ts";
import { describeToolInput } from "./tool-input.ts";

export async function startOutboundServe(): Promise<void> {
  const repoPath = await findRepoRoot(process.cwd());
  const browser = await PlaywrightChromeController.connect({});
  const provider = new ChatGptProvider();
  const active: RememberedConversation = {};
  const handle = serveStdio(() =>
    createOutboundMcpServer(browser, provider, repoPath, active),
  );

  process.once("SIGINT", stopServer);
  process.once("SIGTERM", stopServer);
  console.error("ai-browser-bridge MCP server is listening on stdio");

  function stopServer(): void {
    void handle.close();
    void browser.disconnect();
  }
}

export function createOutboundMcpServer(
  browser: AttachedChrome,
  provider: ChatGptPage,
  repoRoot: string,
  active: RememberedConversation,
): McpServer {
  const server = new McpServer({
    name: "ai-browser-bridge-outbound",
    version: "0.7.15",
  });

  server.registerTool(
    "ask_chatgpt",
    {
      title: "Ask ChatGPT",
      description:
        "Send a prompt to the signed-in ChatGPT account and keep that conversation open. conversationId may be an id or a title. An id is used as given. A title continues only when one conversation matches. Set fresh to start a new one. model and reasoning must be choices on the open page; omit them to leave the page as it is. Send only the new instruction. A prompt that mostly repeats this conversation is refused. When a decision is made, start that turn with Plan:. When the client sends a progress token, each progress message is the full reply so far; show the latest message instead of joining them.",
      inputSchema: describeToolInput(
        {
          type: "object",
          properties: {
            prompt: {
              type: "string",
              description: "The new instruction to send to ChatGPT",
            },
            conversationId: {
              type: "string",
              description:
                "Conversation id, or a title when one conversation matches. Omit to continue the active one.",
            },
            fresh: {
              type: "boolean",
              description: "Start a new ChatGPT conversation",
            },
            timeoutMs: {
              type: "integer",
              exclusiveMinimum: 0,
              description: "Reply wait timeout in ms",
            },
            model: {
              type: "string",
              description:
                "Model shown on the open ChatGPT page. Omit to leave the page as it is.",
            },
            reasoning: {
              type: "string",
              description:
                "Reasoning level shown on the open ChatGPT page. Omit to leave the page as it is.",
            },
          },
          required: ["prompt"],
        },
        readAskArguments,
      ),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (toolArguments, ctx) =>
      await runAskTool(
        toolArguments,
        { browser, provider, repoRoot, active },
        ctx.mcpReq,
      ),
  );

  server.registerTool(
    "search_chatgpt_conversations",
    {
      title: "Search ChatGPT conversations",
      description:
        "List or fuzzy-search ChatGPT sidebar conversations by title and return IDs, titles and URLs.",
      inputSchema: describeToolInput(
        {
          type: "object",
          properties: {
            query: {
              type: "string",
              description: "Fuzzy title query; omit to list conversations",
            },
          },
        },
        readSearchArguments,
      ),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (toolArguments) =>
      await searchChatGptConversations(toolArguments, { browser, provider }),
  );

  return server;
}

interface AskToolArguments {
  prompt: string;
  conversationId?: string | undefined;
  fresh?: boolean | undefined;
  timeoutMs?: number | undefined;
  target: AskTarget;
}

interface ToolRequestMeta {
  _meta?: unknown;
  envelope?: unknown;
  notify: (notice: {
    method: "notifications/progress";
    params: {
      progressToken: string | number;
      progress: number;
      message: string;
    };
  }) => Promise<void>;
}

interface SearchToolArguments {
  query?: string | undefined;
}

interface AskServices {
  browser: AttachedChrome;
  provider: ChatGptPage;
  repoRoot: string;
  active: RememberedConversation;
}

interface SearchServices {
  browser: AttachedChrome;
  provider: ChatGptPage;
}

async function runAskTool(
  toolArguments: AskToolArguments,
  services: AskServices,
  toolRequest: ToolRequestMeta,
): Promise<CallToolResult> {
  const startNew = toolArguments.fresh == true;
  const requested = toolArguments.conversationId;
  const target: AskTarget = {};
  let rememberedId: string | undefined;

  if (toolArguments.target.model != null) {
    target.model = toolArguments.target.model;
  }

  if (toolArguments.target.reasoning != null) {
    target.reasoning = toolArguments.target.reasoning;
  }

  if (startNew) {
    delete services.active.conversationId;
  } else if (requested != null && requested.length > 0) {
    target.query = requested;
  } else {
    rememberedId = services.active.conversationId;
  }

  const progressToken = readProgressToken(toolRequest._meta);
  const listener = readReplyListener(progressToken, toolRequest);

  const chatReply = await askChatGpt(
    services,
    createChatAsk(
      requirePrompt(toolArguments.prompt),
      rememberedId,
      startNew,
      toolArguments.timeoutMs,
      listener,
    ),
    readLocalClientName(toolRequest.envelope),
    target,
  );
  rememberConversation(services.active, chatReply.conversationUrl);

  return createMcpTextReply(chatReply);
}

async function searchChatGptConversations(
  toolArguments: SearchToolArguments,
  services: SearchServices,
): Promise<CallToolResult> {
  const search: ConversationSearchRequest = {};

  if (toolArguments.query != null) search.query = toolArguments.query;

  const conversations = await searchConversations(services, search);

  return createMcpTextReply(conversations);
}

function createMcpTextReply(reply: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(reply, null, 2) }] };
}

function readLocalClientName(envelope: unknown): string {
  if (typeof envelope != "object" || envelope == null) return "local";

  const clientInfo = readEnvelopeField(envelope, CLIENT_INFO_META_KEY);

  if (typeof clientInfo != "object" || clientInfo == null) return "local";
  if ("name" in clientInfo == false) return "local";
  if (typeof clientInfo.name != "string") return "local";

  const name = clientInfo.name.trim();

  if (name.length == 0) return "local";

  return name;
}

function readEnvelopeField(envelope: object, key: string): unknown {
  if (key in envelope == false) return undefined;

  return Reflect.get(envelope, key);
}

function readAskArguments(value: unknown): AskToolArguments {
  const record = readArgumentRecord(value);
  const target: AskTarget = {};
  const model = readComposerName(record, "model");
  const reasoning = readComposerName(record, "reasoning");

  if (model != null) target.model = model;
  if (reasoning != null) target.reasoning = reasoning;

  const ask: AskToolArguments = {
    prompt: readRequiredString(record, "prompt"),
    target,
  };
  const conversationId = readOptionalString(record, "conversationId");
  const fresh = readOptionalBoolean(record, "fresh");
  const timeoutMs = readOptionalPositiveInteger(record, "timeoutMs");

  if (conversationId != null) ask.conversationId = conversationId;
  if (fresh != null) ask.fresh = fresh;
  if (timeoutMs != null) ask.timeoutMs = timeoutMs;

  return ask;
}

function readComposerName(
  record: Record<string, unknown>,
  key: string,
): string | undefined {
  const name = readOptionalString(record, key);

  if (name == null) return undefined;

  const trimmed = name.trim();

  if (trimmed.length == 0) return undefined;

  return trimmed;
}

function readSearchArguments(value: unknown): SearchToolArguments {
  const search: SearchToolArguments = {};
  const query = readOptionalString(readArgumentRecord(value), "query");

  if (query != null) search.query = query;

  return search;
}

function readReplyListener(
  progressToken: string | number | undefined,
  toolRequest: ToolRequestMeta,
): ReplyListener | undefined {
  if (progressToken == null) return undefined;

  return new McpReplyProgress(progressToken, toolRequest);
}

function requirePrompt(candidate: string): string {
  const isEmpty = candidate.length == 0;

  if (isEmpty) throw new Error("prompt is required");

  return candidate;
}
