import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { PlaywrightChromeController } from "@/browser/playwright-cdp.ts";
import { askWebAgent } from "@/capabilities/ask-web-agent.ts";
import { searchConversations } from "@/capabilities/search-conversations.ts";
import { ChatGptProvider } from "@/providers/chatgpt/provider.ts";
import { findRepoRoot } from "@/settings.ts";

export async function startOutboundServe(): Promise<void> {
  const repoPath = await findRepoRoot(process.cwd());
  const browser = await PlaywrightChromeController.connect({});
  const provider = new ChatGptProvider();
  const server = new McpServer({ name: "ai-browser-bridge-v1-outbound", version: "0.1.0" });

  server.registerTool(
    "ask_chatgpt",
    {
      description: "Send a prompt to the real ChatGPT Conversation and return its reply.",
      inputSchema: {
        prompt: z.string(),
        conversationId: z.string().optional(),
        timeoutMs: z.number().int().positive().optional(),
      },
    },
    askChatGpt,
  );

  server.registerTool(
    "search_chatgpt_conversations",
    {
      description: "List or fuzzy-search ChatGPT Conversations from the sidebar.",
      inputSchema: { query: z.string().optional() },
    },
    searchChatGptConversations,
  );

  await server.connect(new StdioServerTransport());

  async function askChatGpt(toolArguments: Record<string, unknown>): Promise<{
    content: Array<{ type: "text"; text: string }>;
  }> {
    const conversationId = toolArguments.conversationId;
    const timeoutMs = toolArguments.timeoutMs;
    const chatReply = await askWebAgent(
      { browser, provider, repoRoot: repoPath },
      {
        prompt: requirePrompt(toolArguments.prompt),
        conversationId: typeof conversationId == "string" ? conversationId : undefined,
        timeoutMs: typeof timeoutMs == "number" ? timeoutMs : undefined,
      },
    );
    return createMcpTextReply(chatReply);
  }

  async function searchChatGptConversations(toolArguments: Record<string, unknown>): Promise<{
    content: Array<{ type: "text"; text: string }>;
  }> {
    const query = toolArguments.query;
    const conversations = await searchConversations(
      { browser, provider },
      { query: typeof query == "string" ? query : undefined },
    );
    return createMcpTextReply(conversations);
  }
}

function createMcpTextReply(reply: unknown): { content: Array<{ type: "text"; text: string }> } {
  return { content: [{ type: "text", text: JSON.stringify(reply, null, 2) }] };
}

function requirePrompt(candidate: unknown): string {
  const isPrompt = typeof candidate == "string";
  if (isPrompt == false) throw new Error("prompt is required");

  const isEmpty = candidate.length == 0;
  if (isEmpty) throw new Error("prompt is required");

  return candidate;
}
