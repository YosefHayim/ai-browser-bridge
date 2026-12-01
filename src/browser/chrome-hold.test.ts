import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { ReplyListener } from "@/chat/reply-listener.ts";
import { openHoldSocket, parseHeldAsk, sendHeldAsk } from "./chrome-hold.ts";

class HeardProgress extends ReplyListener {
  readonly lines: string[] = [];

  override async receive(replyText: string): Promise<void> {
    this.lines.push(replyText);
  }
}

describe("parseHeldAsk", () => {
  test("reads the ask that a later command sends to the open Chrome connection", () => {
    const request = parseHeldAsk(
      JSON.stringify({
        repoRoot: "/repo",
        prompt: "Reply with the two words morning light.",
        speaker: "terminal",
        target: { query: "kept" },
        limits: { startNew: false, timeoutMs: 90_000 },
      }),
    );

    expect(request.prompt).toBe("Reply with the two words morning light.");
    expect(request.target.query).toBe("kept");
    expect(request.limits.startNew).toBe(false);
    expect(request.limits.timeoutMs).toBe(90_000);
  });
});

describe("sendHeldAsk", () => {
  test("reads progress and the final reply from the open connection", async () => {
    const directory = await mkdtemp(join(tmpdir(), "chrome-hold-"));
    const socketPath = join(directory, "chrome.sock");
    const server = createServer(answer);
    const heard = new HeardProgress();

    await new Promise<void>(start);

    try {
      const socket = await openHoldSocket(socketPath);

      if (socket == null) throw new Error("The hold socket did not open.");

      const reply = await sendHeldAsk(
        socket,
        {
          repoRoot: "/repo",
          prompt: "Reply with the two words morning light.",
          speaker: "terminal",
          target: {},
          limits: { startNew: false },
        },
        heard,
      );

      expect(heard.lines).toEqual(["morning"]);
      expect(reply.reply).toBe("morning light");
      expect(reply.conversationUrl).toBe("https://chatgpt.com/c/kept");
    } finally {
      await new Promise<void>(stop);
      await rm(directory, { recursive: true, force: true });
    }

    function answer(connection: Socket): void {
      connection.once("data", writeReply);

      function writeReply(): void {
        connection.write(`${JSON.stringify({ progress: "morning" })}\n`);
        connection.write(
          `${JSON.stringify({
            sessionId: "turn",
            provider: "chatgpt",
            reply: "morning light",
            conversationUrl: "https://chatgpt.com/c/kept",
          })}\n`,
        );
        connection.end();
      }
    }

    function start(finish: () => void): void {
      server.listen(socketPath, finish);
    }

    function stop(finish: () => void): void {
      server.close(finish);
    }
  });
});
