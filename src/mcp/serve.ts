import { type CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import type { ChromeProfileController } from "@/browser/browser-controller.ts";
import { PlaywrightChromeController } from "@/browser/playwright-cdp.ts";
import { askWebAgent } from "@/capabilities/ask-web-agent.ts";
import { searchConversations } from "@/capabilities/search-conversations.ts";
import { ChatGptProvider } from "@/providers/chatgpt/provider.ts";
import type { ChatWebProvider } from "@/providers/types.ts";
import { findRepoRoot } from "@/settings.ts";

export async function startOutboundServe(): Promise<void> {
  const repoPath = await findRepoRoot(process.cwd());
  const browser = await PlaywrightChromeController.connect({});
  const provider = new ChatGptProvider();
  const handle = serveStdio(() => createProtocolServer(browser, provider, repoPath));

  process.once("SIGINT", stopServer);
  process.once("SIGTERM", stopServer);
  console.error("ai-browser-bridge MCP server is listening on stdio");

  function stopServer(): void {
    void handle.close();
  }
}

function createProtocolServer(
  browser: ChromeProfileController,
  provider: ChatWebProvider,
  repoRoot: string,
): McpServer {
  const server = new McpServer({ name: "ai-browser-bridge-outbound", version: "0.7.15" });

  server.registerTool(
    "ask_chatgpt",
    {
      title: "Ask ChatGPT",
      description:
        "Send a prompt to the signed-in ChatGPT account and return the newest assistant reply.",
      inputSchema: z.object({
        prompt: z.string().describe("Prompt to send to ChatGPT"),
        conversationId: z.string().optional().describe("Existing ChatGPT conversation ID"),
        timeoutMs: z.number().int().positive().optional().describe("Reply wait timeout in ms"),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (toolArguments) => await askChatGpt(toolArguments, { browser, provider, repoRoot }),
  );

  server.registerTool(
    "search_chatgpt_conversations",
    {
      title: "Search ChatGPT conversations",
      description:
        "List or fuzzy-search ChatGPT sidebar conversations by title and return IDs, titles and URLs.",
      inputSchema: z.object({
        query: z.string().optional().describe("Fuzzy title query; omit to list conversations"),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (toolArguments) => await searchChatGptConversations(toolArguments, { browser, provider }),
  );

  return server;
}

interface AskToolArguments {
  prompt: string;
  conversationId?: string;
  timeoutMs?: number;
}

interface SearchToolArguments {
  query?: string;
}

interface AskServices {
  browser: ChromeProfileController;
  provider: ChatWebProvider;
  repoRoot: string;
}

interface SearchServices {
  browser: ChromeProfileController;
  provider: ChatWebProvider;
}

async function askChatGpt(
  toolArguments: AskToolArguments,
  services: AskServices,
): Promise<CallToolResult> {
  const chatReply = await askWebAgent(services, {
    prompt: requirePrompt(toolArguments.prompt),
    conversationId: toolArguments.conversationId,
    timeoutMs: toolArguments.timeoutMs,
  });
  return createMcpTextReply(chatReply);
}

async function searchChatGptConversations(
  toolArguments: SearchToolArguments,
  services: SearchServices,
): Promise<CallToolResult> {
  const conversations = await searchConversations(services, { query: toolArguments.query });
  return createMcpTextReply(conversations);
}

function createMcpTextReply(reply: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(reply, null, 2) }] };
}

function requirePrompt(candidate: string): string {
  const isEmpty = candidate.length == 0;
  if (isEmpty) throw new Error("prompt is required");

  return candidate;
}
