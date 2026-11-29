import { randomBytes } from "node:crypto";
import {
  createServer,
  type Server as HttpServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { hostHeaderValidation, toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import {
  createToolRateLimiter,
  type McpToolReply,
  type RepoToolContext,
  runTool,
  toolDefinitions,
} from "./tools.ts";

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
  const rateLimitedContext = { ...toolContext, rateLimiter: createToolRateLimiter() };
  const mcpHandler = createMcpHandler(() => createProtocolServer(rateLimitedContext), {
    responseMode: "json",
  });
  const nodeHandler = toNodeHandler(mcpHandler);
  const validateHost = hostHeaderValidation(["127.0.0.1", "localhost", "[::1]"]);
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
    void answerRequest(request, reply);
  }

  function listen(finish: () => void, reject: (error: Error) => void): void {
    server.once("error", reject);
    server.listen(requestedPort, "127.0.0.1", reportListening);

    function reportListening(): void {
      server.off("error", reject);
      finish();
    }
  }

  async function closeServer(): Promise<void> {
    await mcpHandler.close();
    await new Promise<void>(stopServer);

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

  async function answerRequest(request: IncomingMessage, reply: ServerResponse): Promise<void> {
    const requestUrl = new URL(request.url ?? "/", "http://127.0.0.1");
    const isWrongPath = requestUrl.pathname != "/mcp";
    if (isWrongPath) {
      writeJson(reply, 404, { error: "Not found" });
      return;
    }

    const isHostDenied = validateHost(request, reply) == false;
    if (isHostDenied) return;

    // ChatGPT's custom MCP form accepts only a URL, so keep the query token for local testing.
    const suppliedToken =
      readBearerToken(readHeader(request.headers.authorization)) ??
      readHeader(request.headers["x-bridge-token"]) ??
      requestUrl.searchParams.get("token");
    const isTokenInvalid = suppliedToken != token;
    if (isTokenInvalid) {
      writeJson(reply, 401, { error: "Invalid bridge token" });
      return;
    }

    const allowedOrigins = readAllowedOrigins();
    const isOriginDenied = checkOrigin(readHeader(request.headers.origin), allowedOrigins);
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

    const contentTypeHeader = readHeader(request.headers["content-type"]) ?? "";
    const contentType = contentTypeHeader.toLowerCase();
    const isNotJson = contentType.startsWith("application/json") == false;
    if (isNotJson) {
      writeJson(reply, 415, { error: "Content-Type must be application/json" });
      return;
    }

    await nodeHandler(request, reply);
  }
}

function createProtocolServer(toolContext: RepoToolContext): McpServer {
  const server = new McpServer({ name: "ai-browser-bridge", version: "0.7.15" });

  server.registerTool(
    "read_file",
    toolDefinitions.read_file,
    createToolRunner("read_file", toolContext),
  );
  server.registerTool(
    "grep_code",
    toolDefinitions.grep_code,
    createToolRunner("grep_code", toolContext),
  );
  server.registerTool(
    "git_diff",
    toolDefinitions.git_diff,
    createToolRunner("git_diff", toolContext),
  );
  server.registerTool(
    "apply_patch",
    toolDefinitions.apply_patch,
    createToolRunner("apply_patch", toolContext),
  );
  server.registerTool("install", toolDefinitions.install, createToolRunner("install", toolContext));

  return server;
}

function createToolRunner(
  toolName: string,
  toolContext: RepoToolContext,
): (toolArguments: Record<string, unknown>) => Promise<McpToolReply> {
  return async function runRegisteredTool(
    toolArguments: Record<string, unknown>,
  ): Promise<McpToolReply> {
    return await runTool(toolName, toolArguments, toolContext);
  };
}

function readHeader(candidate: string | string[] | undefined): string | undefined {
  const isText = typeof candidate == "string";
  if (isText) return candidate;

  // Node combines repeated headers into an array; MCP uses the first value.
  const [firstValue] = candidate ?? [];
  return firstValue;
}

function readBearerToken(candidate: string | undefined): string | undefined {
  // Authorization uses the standard Bearer scheme; the token follows the scheme.
  const match = /^Bearer\s+(.+)$/i.exec(candidate ?? "");
  if (match == null) return undefined;

  // Index 1 is the token captured after the Bearer scheme.
  const [, token] = match;
  if (token == null) return undefined;

  return token;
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

function writeJson(reply: ServerResponse, status: number, posted: unknown): void {
  reply.writeHead(status, { "Content-Type": "application/json" });
  reply.end(JSON.stringify(posted));
}
