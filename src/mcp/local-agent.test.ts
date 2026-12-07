import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { describe, expect, test } from "vitest";
import { getExchanges } from "@/chat/exchange-log.ts";
import type { RememberedConversation } from "@/chat/remembered-conversation.ts";
import { HoldingBrowser } from "./holding-browser.ts";
import { createOutboundMcpServer } from "./local-agent.ts";
import { RecordingProvider } from "./recording-provider.ts";

describe("ask_chatgpt", () => {
  test("streams the reply and continues the same Conversation", async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), "bridge-serve-"));
    const active: RememberedConversation = {};
    const provider = new RecordingProvider();
    const browser = new HoldingBrowser();
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const handle = serveStdio(
      () => createOutboundMcpServer(browser, provider, repoRoot, active),
      {
        transport: serverTransport,
      },
    );
    const client = new Client(
      { name: "bridge-serve-test", version: "0.0.0" },
      { versionNegotiation: { mode: { pin: "2026-07-28" } } },
    );
    const heard: string[] = [];
    const progressValues: number[] = [];

    try {
      await client.connect(clientTransport);

      const firstReply = await client.callTool(
        { name: "ask_chatgpt", arguments: { prompt: "hello" } },
        {
          onprogress(progress) {
            progressValues.push(progress.progress);
            if (progress.message != null) heard.push(progress.message);
          },
        },
      );
      const secondReply = await client.callTool({
        name: "ask_chatgpt",
        arguments: { prompt: "again" },
      });
      const freshReply = await client.callTool({
        name: "ask_chatgpt",
        arguments: { prompt: "start", fresh: true },
      });

      expect(heard).toEqual(["Hello", "Hello there"]);
      const firstProgress = progressValues[0];
      const secondProgress = progressValues[1];
      if (firstProgress == null || secondProgress == null) {
        throw new Error("Expected two progress updates");
      }
      expect(secondProgress).toBeGreaterThan(firstProgress);
      expect(pickToolReply(firstReply)).toContain("Hello there");
      expect(pickToolReply(firstReply)).toContain("/c/kept");
      expect(provider.opened[1]?.conversationId).toBe("kept");
      expect(pickToolReply(secondReply)).toContain("Still here");
      expect(provider.opened[2]?.startNew).toBe(true);
      expect(provider.opened[2]?.conversationId).toBeUndefined();
      expect(pickToolReply(freshReply)).toContain("Fresh");
      expect(browser.page.url()).toBe("https://chatgpt.com/c/fresh");

      const exchanges = await getExchanges(repoRoot);
      expect(exchanges.map(describeExchange)).toEqual([
        "bridge-serve-test -> chatgpt: hello",
        "chatgpt -> bridge-serve-test: Hello there",
        "bridge-serve-test -> chatgpt: again",
        "chatgpt -> bridge-serve-test: Still here",
        "bridge-serve-test -> chatgpt: start",
        "chatgpt -> bridge-serve-test: Fresh",
      ]);
      expect(exchanges[1]?.conversationId).toBe("kept");
      expect(exchanges[2]?.conversationId).toBe("kept");
      expect(exchanges[5]?.conversationId).toBe("fresh");
    } finally {
      await client.close();
      await handle.close();
      await rm(repoRoot, { recursive: true, force: true });
    }
  });
});

function pickToolReply(reply: {
  content: Array<{ type: string; text?: string }>;
}): string {
  return reply.content.map(pickBlockWords).join("\n");
}

function pickBlockWords(replyBlock: { text?: string }): string {
  return replyBlock.text ?? "";
}

function describeExchange(exchange: {
  from: string;
  to: string;
  text: string;
}): string {
  return `${exchange.from} -> ${exchange.to}: ${exchange.text}`;
}
