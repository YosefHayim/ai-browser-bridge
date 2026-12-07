// Serves the repo tools to ChatGPT over HTTP.
// It checks the origin, the token, and the approval before a tool runs.

import { randomBytes } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import {
  hostHeaderValidation,
  type NodeIncomingMessageLike,
  toNodeHandler,
} from "@modelcontextprotocol/node";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { isWhitespaceCharacter } from "@/common/text-characters.ts";
import {
  createToolRateLimiter,
  type McpToolReply,
  type RepoToolSetup,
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
  toolSetup: RepoToolSetup,
  requestedPort: number,
): Promise<InboundMcpServerHandle> {
  // 24 bytes is high entropy for the loopback-only MCP endpoint token.
  const serverToken = randomBytes(24).toString("base64url");
  const rateLimitedSetup = {
    ...toolSetup,
    rateLimiter: createToolRateLimiter(),
  };
  const mcpHandler = createMcpHandler(
    () => createProtocolServer(rateLimitedSetup),
    {
      responseMode: "json",
    },
  );
  const nodeHandler = toNodeHandler(mcpHandler);
  const validateHost = hostHeaderValidation([
    "127.0.0.1",
    "localhost",
    "[::1]",
  ]);
  const server = createServer(answerIncoming);
  await new Promise<void>(listen);
  const port = pickBoundPort(server, requestedPort);

  return {
    port,
    token: serverToken,
    localUrl: `http://127.0.0.1:${port}/mcp?token=${serverToken}`,
    close: closeServer,
  };

  function answerIncoming(
    request: IncomingMessage,
    reply: ServerResponse,
  ): void {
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

    function stopServer(
      finish: () => void,
      reject: (error: Error) => void,
    ): void {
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

  async function answerRequest(
    request: IncomingMessage,
    reply: ServerResponse,
  ): Promise<void> {
    const requestUrl = new URL(request.url ?? "/", "http://127.0.0.1");
    const isWrongPath = requestUrl.pathname != "/mcp";
    if (isWrongPath) {
      sendHttpReply(reply, 404, { error: "Not found" });
      return;
    }

    const isHostDenied = validateHost(request, reply) == false;
    if (isHostDenied) return;

    // ChatGPT's custom MCP form accepts only a URL, so keep the query token for local testing.
    const suppliedToken =
      pickBearerToken(pickHeader(request.headers.authorization)) ??
      pickHeader(request.headers["x-bridge-token"]) ??
      requestUrl.searchParams.get("token");
    const isTokenInvalid = suppliedToken != serverToken;
    if (isTokenInvalid) {
      sendHttpReply(reply, 401, { error: "Invalid bridge token" });
      return;
    }

    const allowedOrigins = pickAllowedOrigins();
    const isOriginDenied = isDeniedOrigin(
      pickHeader(request.headers.origin),
      allowedOrigins,
    );
    if (isOriginDenied) {
      sendHttpReply(reply, 403, { error: "Origin not allowed" });
      return;
    }

    const isNotPost = request.method != "POST";
    if (isNotPost) {
      reply.writeHead(405, { Allow: "POST" });
      reply.end("This MCP server is stateless JSON-only; use POST.");
      return;
    }

    const mediaTypeHeader = pickHeader(request.headers["content-type"]) ?? "";
    const mediaType = mediaTypeHeader.toLowerCase();
    const isWrongMediaType = mediaType.startsWith("application/json") == false;

    if (isWrongMediaType) {
      sendHttpReply(reply, 415, {
        error: "Content-Type must be application/json",
      });
      return;
    }

    await nodeHandler(createHandlerRequest(request), reply);
  }
}

function createProtocolServer(toolSetup: RepoToolSetup): McpServer {
  const server = new McpServer({
    name: "ai-browser-bridge",
    version: "0.7.15",
  });

  server.registerTool(
    "read_file",
    toolDefinitions.read_file,
    createToolRunner("read_file", toolSetup),
  );
  server.registerTool(
    "grep_code",
    toolDefinitions.grep_code,
    createToolRunner("grep_code", toolSetup),
  );
  server.registerTool(
    "git_diff",
    toolDefinitions.git_diff,
    createToolRunner("git_diff", toolSetup),
  );
  server.registerTool(
    "apply_patch",
    toolDefinitions.apply_patch,
    createToolRunner("apply_patch", toolSetup),
  );
  server.registerTool(
    "install",
    toolDefinitions.install,
    createToolRunner("install", toolSetup),
  );

  return server;
}

function createToolRunner(
  toolName: string,
  toolSetup: RepoToolSetup,
): (toolArguments: Record<string, unknown>) => Promise<McpToolReply> {
  return async function runRegisteredTool(
    toolArguments: Record<string, unknown>,
  ): Promise<McpToolReply> {
    return await runTool(toolName, toolArguments, toolSetup);
  };
}

function createHandlerRequest(
  request: IncomingMessage,
): NodeIncomingMessageLike {
  const headers: Record<string, string | string[] | undefined> = {};
  for (const [name, value] of Object.entries(request.headers)) {
    headers[name] = value;
  }

  const handlerRequest: NodeIncomingMessageLike = {
    headers,
    async *[Symbol.asyncIterator]() {
      yield* request;
    },
  };

  if (request.method != null) handlerRequest.method = request.method;
  if (request.url != null) handlerRequest.url = request.url;

  return handlerRequest;
}

function pickHeader(
  candidate: string | string[] | undefined,
): string | undefined {
  const isString = typeof candidate == "string";

  if (isString) return candidate;

  // Node combines repeated headers into an array; MCP uses the first value.
  const [firstHeader] = candidate ?? [];
  return firstHeader;
}

// The token after the word Bearer and the spaces that follow it.
// "Bearer abc" gives "abc". "BearerToken" is not a bearer header.
function pickBearerToken(candidate: string | undefined): string | undefined {
  if (candidate == null) return undefined;

  const scheme = "bearer";
  const head = candidate.slice(0, scheme.length).toLowerCase();

  if (head != scheme) return undefined;

  let index = scheme.length;
  const first = candidate[index];

  if (first == null || isWhitespaceCharacter(first) == false) return undefined;

  while (index < candidate.length) {
    const character = candidate[index];

    if (character == null || isWhitespaceCharacter(character) == false) break;

    index += 1;
  }

  const presentedToken = candidate.slice(index);
  const isPresentedTokenBlank = presentedToken.length == 0;

  if (isPresentedTokenBlank) return undefined;

  return presentedToken;
}

function pickAllowedOrigins(): string[] {
  const configuredOrigins = (process.env["AI_BRIDGE_ALLOWED_ORIGINS"] ?? "")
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

function isDeniedOrigin(
  origin: string | undefined,
  allowedOrigins: string[],
): boolean {
  const hasAllowedOrigins = allowedOrigins.length > 0;

  if (hasAllowedOrigins == false) return false;

  const hasOrigin = origin != null;

  if (hasOrigin == false) return false;

  const isAllowed = allowedOrigins.includes(origin);

  return isAllowed == false;
}

function pickBoundPort(server: Server, fallback: number): number {
  const address = server.address();
  const isAddressObject = typeof address == "object";

  if (isAddressObject == false) return fallback;
  if (address == null) return fallback;

  return address.port;
}

function sendHttpReply(
  reply: ServerResponse,
  httpStatus: number,
  replyDocument: unknown,
): void {
  reply.writeHead(httpStatus, { "Content-Type": "application/json" });

  reply.end(JSON.stringify(replyDocument));
}
