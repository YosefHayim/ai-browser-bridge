// Serves ask and search to a local coding agent over stdio MCP.
// Each ask continues the remembered ChatGPT conversation and records who sent it.

import {
  type CallToolResult,
  CLIENT_INFO_META_KEY,
  McpServer,
} from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import {
  type AskTarget,
  type AskTools,
  askChatGpt,
  createChatAsk,
} from "@/chat/ask-chatgpt.ts";
import { pickProgressToken } from "@/chat/growing-reply.ts";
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
  type AskLimits,
  askThroughChromeHold,
  callThroughChromeHold,
  type HoldCall,
} from "@/chrome-hold/chrome-hold.ts";
import { findRepoRoot } from "@/cli/settings.ts";
import {
  type ChatGptPage,
  chatgpt,
} from "@/providers/chatgpt/chatgpt-provider.ts";
import {
  pickArgumentFields,
  pickOptionalBoolean,
  pickOptionalPositiveInteger,
  pickOptionalString,
  pickRequiredString,
} from "./check-arguments.ts";
import { McpReplyProgress } from "./reply-progress.ts";
import { describeToolArguments } from "./tool-arguments.ts";

export async function startOutboundServe(): Promise<void> {
  const repoPath = await findRepoRoot(process.cwd());
  const active: RememberedConversation = {};
  const handle = serveStdio(() =>
    createOutboundMcpServer(getSharedChrome(), chatgpt, repoPath, active, true),
  );

  process.once("SIGINT", stopServer);
  process.once("SIGTERM", stopServer);
  console.error("ai-browser-bridge MCP server is listening on stdio");

  function stopServer(): void {
    void handle.close();
  }
}

function getSharedChrome(): AttachedChrome {
  return {
    findOrOpenPage: refusePrivateChrome,
    findOrOpenMatchingPage: refusePrivateChrome,
    openPage: refusePrivateChrome,
    async disconnect() {},
  };
}

function refusePrivateChrome(): Promise<never> {
  return Promise.reject(
    new Error("bridge serve uses the shared Chrome connection."),
  );
}

export function createOutboundMcpServer(
  browser: AttachedChrome,
  provider: ChatGptPage,
  repoRoot: string,
  active: RememberedConversation,
  throughHold = false,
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
      inputSchema: describeToolArguments(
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
            file: {
              type: "string",
              description: "Local file to attach from this computer",
            },
            search: {
              type: "boolean",
              description: "Turn on Web search for this ask",
            },
            image: {
              type: "boolean",
              description: "Turn on Create image for this ask",
            },
            research: {
              type: "boolean",
              description: "Turn on Deep research for this ask",
            },
          },
          required: ["prompt"],
        },
        pickAskArguments,
      ),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (toolArguments, mcpCall) =>
      await runAskTool(
        toolArguments,
        { browser, provider, repoRoot, active, throughHold },
        mcpCall.mcpReq,
      ),
  );

  server.registerTool(
    "search_chatgpt_conversations",
    {
      title: "Search ChatGPT conversations",
      description:
        "List or fuzzy-search ChatGPT sidebar conversations by title and return IDs, titles and URLs.",
      inputSchema: describeToolArguments(
        {
          type: "object",
          properties: {
            query: {
              type: "string",
              description: "Fuzzy title query; omit to list conversations",
            },
          },
        },
        pickSearchArguments,
      ),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (toolArguments) =>
      await searchChatGptConversations(toolArguments, {
        browser,
        provider,
        throughHold,
      }),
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
  throughHold: boolean;
}

interface SearchServices {
  browser: AttachedChrome;
  provider: ChatGptPage;
  throughHold: boolean;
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

  if (toolArguments.target.tools != null) {
    target.tools = toolArguments.target.tools;
  }

  if (startNew) {
    delete services.active.conversationId;
  } else if (requested != null && requested.length > 0) {
    target.query = requested;
  } else {
    rememberedId = services.active.conversationId;
  }

  const progressToken = pickProgressToken(toolRequest._meta);
  const listener = createReplyListener(progressToken, toolRequest);

  if (services.throughHold) {
    return await askThroughHold(
      toolArguments,
      services,
      target,
      startNew,
      rememberedId,
      listener,
      toolRequest,
    );
  }

  const chatReply = await askChatGpt(
    services,
    createChatAsk(
      requirePrompt(toolArguments.prompt),
      rememberedId,
      startNew,
      toolArguments.timeoutMs,
      listener,
    ),
    pickLocalClientName(toolRequest.envelope),
    target,
  );
  rememberConversation(services.active, chatReply.conversationUrl);

  return createMcpReply(chatReply);
}

async function askThroughHold(
  toolArguments: AskToolArguments,
  services: AskServices,
  target: AskTarget,
  startNew: boolean,
  rememberedId: string | undefined,
  listener: ReplyListener | undefined,
  toolRequest: ToolRequestMeta,
): Promise<CallToolResult> {
  const limits: AskLimits = { startNew };

  if (toolArguments.timeoutMs != null) {
    limits.timeoutMs = toolArguments.timeoutMs;
  }
  if (rememberedId != null) limits.conversationId = rememberedId;

  const askAnswer = await askThroughChromeHold(
    {
      repoRoot: services.repoRoot,
      prompt: requirePrompt(toolArguments.prompt),
      speaker: pickLocalClientName(toolRequest.envelope),
      target,
      limits,
    },
    listener,
  );

  rememberConversation(services.active, askAnswer.reply.conversationUrl);

  return createMcpReply(askAnswer.reply);
}

async function searchChatGptConversations(
  toolArguments: SearchToolArguments,
  services: SearchServices,
): Promise<CallToolResult> {
  if (services.throughHold) {
    const call: HoldCall = { kind: "conversations", address: {} };

    if (toolArguments.query != null) call.query = toolArguments.query;

    const holdAnswer = await callThroughChromeHold(call);

    return createMcpReply(holdAnswer.heldMessage);
  }

  const search: ConversationSearchRequest = {};

  if (toolArguments.query != null) search.query = toolArguments.query;

  const conversations = await searchConversations(services, search);

  return createMcpReply(conversations);
}

function createMcpReply(reply: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(reply, null, 2) }] };
}

function pickLocalClientName(envelope: unknown): string {
  if (typeof envelope != "object" || envelope == null) return "local";

  const clientDetails = pickEnvelopeField(envelope, CLIENT_INFO_META_KEY);

  if (typeof clientDetails != "object" || clientDetails == null) return "local";
  if ("name" in clientDetails == false) return "local";
  if (typeof clientDetails.name != "string") return "local";

  const name = clientDetails.name.trim();

  if (name.length == 0) return "local";

  return name;
}

function pickEnvelopeField(envelope: object, key: string): unknown {
  if (key in envelope == false) return undefined;

  return Reflect.get(envelope, key);
}

function pickAskArguments(toolArguments: unknown): AskToolArguments {
  const argumentFields = pickArgumentFields(toolArguments);
  const target: AskTarget = {};
  const model = pickComposerName(argumentFields, "model");
  const reasoning = pickComposerName(argumentFields, "reasoning");

  if (model != null) target.model = model;
  if (reasoning != null) target.reasoning = reasoning;

  const tools = pickAskTools(argumentFields);

  if (tools != null) target.tools = tools;

  const ask: AskToolArguments = {
    prompt: pickRequiredString(argumentFields, "prompt"),
    target,
  };
  const conversationId = pickOptionalString(argumentFields, "conversationId");
  const fresh = pickOptionalBoolean(argumentFields, "fresh");
  const timeoutMs = pickOptionalPositiveInteger(argumentFields, "timeoutMs");

  if (conversationId != null) ask.conversationId = conversationId;
  if (fresh != null) ask.fresh = fresh;
  if (timeoutMs != null) ask.timeoutMs = timeoutMs;

  return ask;
}

function pickAskTools(
  argumentFields: Record<string, unknown>,
): AskTools | undefined {
  const filePath = pickOptionalString(argumentFields, "file");
  const search = pickOptionalBoolean(argumentFields, "search") == true;
  const image = pickOptionalBoolean(argumentFields, "image") == true;
  const research = pickOptionalBoolean(argumentFields, "research") == true;
  const hasFile = filePath != null && filePath.length > 0;
  const hasTool = search || image || research || hasFile;

  if (hasTool == false) return undefined;

  const tools: AskTools = { search, image, research };

  if (filePath != null && filePath.length > 0) tools.filePaths = [filePath];

  return tools;
}

function pickComposerName(
  argumentFields: Record<string, unknown>,
  key: string,
): string | undefined {
  const name = pickOptionalString(argumentFields, key);

  if (name == null) return undefined;

  const trimmed = name.trim();

  if (trimmed.length == 0) return undefined;

  return trimmed;
}

function pickSearchArguments(toolArguments: unknown): SearchToolArguments {
  const search: SearchToolArguments = {};
  const query = pickOptionalString(pickArgumentFields(toolArguments), "query");

  if (query != null) search.query = query;

  return search;
}

function createReplyListener(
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
