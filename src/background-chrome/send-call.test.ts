import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { openSocketAt } from "@/background-chrome/open-socket.ts";
import {
  openChromeIfShown,
  sendCallOverSocket,
  sendCallToCurrentProcess,
} from "@/background-chrome/send-call.ts";
import { ReplyListener } from "@/chat/reply-listener.ts";

class HeardProgress extends ReplyListener {
  readonly lines: string[] = [];

  override async receive(reply: string): Promise<void> {
    this.lines.push(reply);
  }
}

describe("openChromeIfShown", () => {
  test.each([
    {
      rule: "opens the bridge Chrome for a command with --show",
      address: {},
      isShown: true,
      openedCount: 1,
    },
    {
      rule: "leaves it to the background process without --show",
      address: {},
      isShown: false,
      openedCount: 0,
    },
    {
      rule: "opens nothing when the command names its own Chrome",
      address: { cdpUrl: "http://127.0.0.1:9222" },
      isShown: true,
      openedCount: 0,
    },
    {
      rule: "opens nothing when the command names its own port",
      address: { debugPort: 9222 },
      isShown: true,
      openedCount: 0,
    },
  ])("$rule", async ({ address, isShown, openedCount }) => {
    let chromeOpenedCount = 0;

    await openChromeIfShown(address, isShown, async function openChrome() {
      chromeOpenedCount += 1;

      return "http://127.0.0.1:9333";
    });

    expect(chromeOpenedCount).toBe(openedCount);
  });
});

describe("sendCallOverSocket", () => {
  test("reads progress and the final reply from the open connection", async () => {
    const directory = await mkdtemp(join(tmpdir(), "background-chrome-"));
    const socketPath = join(directory, "chrome.sock");
    const server = createServer(answer);
    const heard = new HeardProgress();

    await listen(server, socketPath);

    try {
      const socket = await openSocketAt(socketPath);

      if (socket == null) {
        throw new Error("The background process socket did not open.");
      }

      const unparsedAnswer = await sendCallOverSocket(
        socket,
        {
          prompt: "Reply with the two words morning light.",
          target: {},
          limits: { startNew: false },
        },
        heard,
      );

      expect(heard.lines).toEqual(["morning"]);
      expect(unparsedAnswer).toEqual({
        provider: "chatgpt",
        reply: "morning light",
        conversationUrl: "https://chatgpt.com/c/kept",
      });
    } finally {
      await new Promise<void>(stop);
      await rm(directory, { recursive: true, force: true });
    }

    function answer(connection: Socket): void {
      connection.once("data", sendReply);

      function sendReply(): void {
        connection.write(`${JSON.stringify({ progress: "morning" })}\n`);
        connection.write(
          `${JSON.stringify({
            provider: "chatgpt",
            reply: "morning light",
            conversationUrl: "https://chatgpt.com/c/kept",
          })}\n`,
        );
        connection.end();
      }
    }

    function stop(finish: () => void): void {
      server.close(finish);
    }
  });
});

describe("sendCallToCurrentProcess", () => {
  test("sends the call again to a new background process after an outdated answer", async () => {
    const folder = await mkdtemp(join(tmpdir(), "background-restart-"));
    const outdatedPath = join(folder, "old.sock");
    const newPath = join(folder, "new.sock");
    const heardCalls: string[] = [];
    const outdatedProcess = createServer(function answerOutdated(connection) {
      connection.once("data", function sendOutdated(chunk) {
        heardCalls.push(`old:${String(chunk).trim()}`);
        connection.end(`${JSON.stringify({ holdOutdated: true })}\n`);
      });
    });
    const newProcess = createServer(function answerCall(connection) {
      connection.once("data", function sendReply(chunk) {
        heardCalls.push(`new:${String(chunk).trim()}`);
        connection.end(`${JSON.stringify({ result: "done" })}\n`);
      });
    });

    await listen(outdatedProcess, outdatedPath);
    await listen(newProcess, newPath);

    try {
      const outdatedSocket = await openSocketAt(outdatedPath);

      if (outdatedSocket == null) {
        throw new Error("No socket.");
      }

      async function openNewProcessSocket() {
        const newProcessSocket = await openSocketAt(newPath);

        if (newProcessSocket == null) {
          throw new Error("No socket.");
        }

        return newProcessSocket;
      }

      const unparsedAnswer = await sendCallToCurrentProcess(
        outdatedSocket,
        { kind: "ping" },
        undefined,
        openNewProcessSocket,
      );

      expect(unparsedAnswer).toBe("done");
      expect(heardCalls).toEqual([
        'old:{"kind":"ping"}',
        'new:{"kind":"ping"}',
      ]);
    } finally {
      outdatedProcess.close();
      newProcess.close();
      await rm(folder, { recursive: true, force: true });
    }
  });

  test("does not retry an error that is not about the age of the process", async () => {
    const folder = await mkdtemp(join(tmpdir(), "background-restart-"));
    const socketPath = join(folder, "chrome.sock");
    const failingProcess = createServer(function answerFailure(connection) {
      connection.once("data", function sendFailure() {
        connection.end(`${JSON.stringify({ error: "Chrome is closed." })}\n`);
      });
    });

    await listen(failingProcess, socketPath);

    try {
      const socket = await openSocketAt(socketPath);

      if (socket == null) {
        throw new Error("No socket.");
      }

      async function neverOpenNewProcessSocket(): Promise<never> {
        throw new Error("A new background process should not start.");
      }

      await expect(
        sendCallToCurrentProcess(
          socket,
          { kind: "ping" },
          undefined,
          neverOpenNewProcessSocket,
        ),
      ).rejects.toThrow("Chrome is closed.");
    } finally {
      failingProcess.close();
      await rm(folder, { recursive: true, force: true });
    }
  });
});

function listen(server: Server, path: string): Promise<void> {
  return new Promise((resolve) => {
    server.listen(path, resolve);
  });
}
