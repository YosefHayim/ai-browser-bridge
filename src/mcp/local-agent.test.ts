import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { getExchanges } from "@/chat/exchange-log.ts";
import type { RememberedConversation } from "@/chat/remembered-conversation.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import { openConversation } from "@/providers/chatgpt/chatgpt-conversations.ts";
import type { ChatGptPage } from "@/providers/chatgpt/chatgpt-provider.ts";
import {
  pickSiteLabel,
  type SidebarConversation,
} from "@/providers/sites/chat-site.ts";
import { HoldingBrowser } from "./holding-browser.ts";
import { createOutboundMcpServer } from "./local-agent.ts";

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

// Stands in for the ChatGPT page: records which conversation was opened
// and returns a fixed reply.
class RecordingProvider implements ChatGptPage {
  readonly id = "chatgpt" as const;
  readonly label = pickSiteLabel(this.id);
  readonly homeUrl = "https://chatgpt.com/";
  readonly opened: Array<{ conversationId?: string; startNew?: boolean }> = [];
  private turn = 0;

  async isSignedIn(): Promise<boolean> {
    return true;
  }

  async openConversation(
    page: ChromeTab,
    conversationId?: string,
    startNew?: boolean,
  ): Promise<void> {
    const openedTurn: { conversationId?: string; startNew?: boolean } = {};
    if (conversationId != null) openedTurn.conversationId = conversationId;
    if (startNew != null) openedTurn.startNew = startNew;
    this.opened.push(openedTurn);
    await openConversation(page, conversationId, startNew);
  }

  async listConversations(): Promise<SidebarConversation[]> {
    return [];
  }

  async sendPrompt(page: ChromeTab, prompt: string): Promise<void> {
    await page.fill([], prompt);
  }

  async listComposerChoices(): Promise<string[]> {
    return [];
  }

  async chooseComposerChoice(): Promise<void> {}

  async chooseModel(): Promise<void> {}

  async stopReply(): Promise<void> {}

  async getReplies(): Promise<string[]> {
    return [];
  }

  async getThread(): Promise<[]> {
    return [];
  }

  async waitForReply(
    page: ChromeTab,
    _previousReplies: readonly string[],
    _timeoutMs: number,
    listener?: ReplyListener,
  ): Promise<string> {
    this.turn += 1;
    if (this.turn == 1) {
      await listener?.receive("Hello");
      await listener?.receive("Hello there");
      await page.goto("https://chatgpt.com/c/kept");
      return "Hello there";
    }

    if (this.turn == 2) return "Still here";

    await page.goto("https://chatgpt.com/c/fresh");
    return "Fresh";
  }

  async openPluginsPage(): Promise<void> {}
}
