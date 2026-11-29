import { randomBytes } from "node:crypto";
import {
  createServer,
  type Server as HttpServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { McpToolReply, RepoToolContext } from "./tools.ts";
import { runTool, toolSchemas } from "./tools.ts";

export interface InboundMcpServerHandle {
  port: number;
  token: string;
  localUrl: string;
  close(): Promise<void>;
}

export async function startInboundMcpServer(
  toolContext: RepoToolContext,
  requestedPort: number,
): Promise<InboundMcpServerHandle> {
  // 24 bytes is high entropy for the loopback-only MCP endpoint token.
  const token = randomBytes(24).toString("base64url");
  const server = createServer(answerIncoming);
  await new Promise<void>(listen);
  const port = readBoundPort(server, requestedPort);

  return {
    port,
    token,
    localUrl: `http://127.0.0.1:${port}/mcp?token=${token}`,
    close: closeServer,
  };

  function answerIncoming(request: IncomingMessage, reply: ServerResponse): void {
    void answerRequest(request, reply, toolContext, token);
  }

  function listen(finish: () => void, reject: (error: Error) => void): void {
    server.once("error", reject);
    server.listen(requestedPort, "127.0.0.1", reportListening);

    function reportListening(): void {
      server.off("error", reject);
      finish();
    }
  }

  function closeServer(): Promise<void> {
    return new Promise<void>(stopServer);

    function stopServer(finish: () => void, reject: (error: Error) => void): void {
      server.close(finishClose);

      function finishClose(error?: Error): void {
        if (error == null) {
          finish();
          return;
        }
        reject(error);
      }
    }
  }
}

async function answerRequest(
  request: IncomingMessage,
  reply: ServerResponse,
  toolContext: RepoToolContext,
  token: string,
): Promise<void> {
  const requestUrl = new URL(request.url ?? "/", "http://127.0.0.1");
  const isWrongPath = requestUrl.pathname != "/mcp";
  if (isWrongPath) {
    writeJson(reply, 404, { error: "Not found" });
    return;
  }

  const suppliedToken = request.headers["x-bridge-token"] ?? requestUrl.searchParams.get("token");
  const isTokenInvalid = suppliedToken != token;
  if (isTokenInvalid) {
    writeJson(reply, 401, { error: "Invalid bridge token" });
    return;
  }

  const allowedOrigins = readAllowedOrigins();
  const isOriginDenied = checkOrigin(request.headers.origin, allowedOrigins);
  if (isOriginDenied) {
    writeJson(reply, 403, { error: "Origin not allowed" });
    return;
  }

  const isNotPost = request.method != "POST";
  if (isNotPost) {
    reply.writeHead(405, { Allow: "POST" });
    reply.end("This MCP server is stateless JSON-only; use POST.");
    return;
  }

  try {
    const postedJson = await readPostedJson(request);
    const protocolServer = createProtocolServer(toolContext);
    const transport = new StreamableHTTPServerTransport({
      enableJsonResponse: true,
      sessionIdGenerator: undefined,
    });

    reply.once("close", closeProtocol);
    await protocolServer.connect(transport);
    await transport.handleRequest(request, reply, postedJson);

    function closeProtocol(): void {
      void protocolServer.close();
      void transport.close();
    }
  } catch (error) {
    if (reply.headersSent == false) {
      writeJson(reply, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
}

function createProtocolServer(toolContext: RepoToolContext): McpServer {
  const server = new McpServer({ name: "ai-browser-bridge-v1", version: "0.1.0" });

  for (const [toolName, inputSchema] of Object.entries(toolSchemas)) {
    async function callTool(toolArguments: Record<string, unknown>): Promise<McpToolReply> {
      return await runTool(toolName, toolArguments, toolContext);
    }

    server.registerTool(
      toolName,
      {
        description: `Bridge Tool: ${toolName}`,
        inputSchema,
      },
      callTool,
    );
  }

  return server;
}

function readAllowedOrigins(): string[] {
  const configuredOrigins = (process.env.AI_BRIDGE_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map(trimOrigin)
    .filter(isNonEmptyOrigin);
  const hasConfiguredOrigins = configuredOrigins.length > 0;
  if (hasConfiguredOrigins) return configuredOrigins;

  return ["https://chatgpt.com"];
}

function trimOrigin(origin: string): string {
  return origin.trim();
}

function isNonEmptyOrigin(origin: string): boolean {
  return origin.length > 0;
}

function checkOrigin(origin: string | undefined, allowedOrigins: string[]): boolean {
  const hasAllowedOrigins = allowedOrigins.length > 0;
  if (hasAllowedOrigins == false) return false;

  const hasOrigin = origin != null;
  if (hasOrigin == false) return false;

  const isAllowed = allowedOrigins.includes(origin);
  return isAllowed == false;
}

function readBoundPort(server: HttpServer, fallback: number): number {
  const address = server.address();
  const isAddressObject = typeof address == "object";
  if (isAddressObject == false) return fallback;
  if (address == null) return fallback;

  return address.port;
}

async function readPostedJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(typeof chunk == "string" ? Buffer.from(chunk) : chunk);
  }

  const postedText = Buffer.concat(chunks).toString("utf8");
  const isEmpty = postedText.length == 0;
  if (isEmpty) return undefined;

  return JSON.parse(postedText);
}

function writeJson(reply: ServerResponse, status: number, posted: unknown): void {
  reply.writeHead(status, { "Content-Type": "application/json" });
  reply.end(JSON.stringify(posted));
}
