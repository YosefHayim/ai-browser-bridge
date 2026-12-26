import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { PlaywrightChromeController } from "@/browser/attach-chrome.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { HoldingBrowser } from "@/chat/holding-browser.ts";
import { ReplyListener } from "@/chat/reply-listener.ts";
import {
  ChromeHold,
  chooseHoldEndpoint,
  createChromeHoldEnvironment,
  openHoldSocket,
  parseHeldAsk,
  parseHoldCall,
  sendHoldCall,
} from "./chrome-hold.ts";
import { DotQueueRunner } from "./dot-queue-runner.ts";
import type { HoldAddress } from "./hold-call.ts";

class HeardProgress extends ReplyListener {
  readonly lines: string[] = [];

  override async receive(reply: string): Promise<void> {
    this.lines.push(reply);
  }
}

describe("parseHeldAsk", () => {
  test("reads the ask that a later command sends to the open Chrome connection", () => {
    const request = parseHeldAsk(
      JSON.stringify({
        prompt: "Reply with the two words morning light.",
        target: { query: "kept" },
        limits: { startNew: false, timeoutMs: 90_000 },
      }),
    );

    expect(request.prompt).toBe("Reply with the two words morning light.");
    expect(request.target.query).toBe("kept");
    expect(request.limits.startNew).toBe(false);
    expect(request.limits.timeoutMs).toBe(90_000);
  });

  test("reads a separate-tab ask for a new chat", () => {
    const heldAsk = parseHeldAsk(
      JSON.stringify({
        prompt: "hello",
        target: {},
        limits: { startNew: true, separateTab: true },
      }),
    );

    expect(heldAsk.limits.separateTab).toBe(true);
  });

  test("refuses a separate-tab ask for an open chat", () => {
    const askLine = JSON.stringify({
      prompt: "hello",
      target: {},
      limits: { startNew: false, separateTab: true },
    });

    expect(() => parseHeldAsk(askLine)).toThrow(
      "Chrome hold received a separate-tab ask for an open chat.",
    );
  });

  test("refuses a separate-tab flag that is not true or false", () => {
    const askLine = JSON.stringify({
      prompt: "hello",
      target: {},
      limits: { startNew: true, separateTab: "yes" },
    });

    expect(() => parseHeldAsk(askLine)).toThrow(
      "Chrome hold received an ask it could not read.",
    );
  });
});

describe("parseHoldCall", () => {
  test("reads a project file and the ask tools", () => {
    const filing = parseHoldCall(
      JSON.stringify({
        kind: "projects",
        action: {
          name: "file",
          title: "Bridge file desk",
          dryRun: true,
        },
      }),
    );
    const ask = parseHoldCall(
      JSON.stringify({
        kind: "ask",
        address: { debugPort: 9222 },
        ask: {
          prompt: "hello",
          target: {
            tools: {
              search: true,
              image: false,
              research: false,
              filePaths: ["/tmp/paper.txt"],
            },
          },
          limits: { startNew: true },
        },
      }),
    );

    expect(filing.kind).toBe("projects");
    expect(filing.action).toEqual({
      name: "file",
      title: "Bridge file desk",
      dryRun: true,
      scrolls: 80,
    });
    expect(ask.address.debugPort).toBe(9222);
    expect(ask.address.provider).toBeUndefined();

    const claude = parseHoldCall(
      JSON.stringify({
        kind: "thread",
        address: { provider: "claude" },
        query: "kept",
      }),
    );

    expect(claude.address.provider).toBe("claude");
    expect(claude.query).toBe("kept");
    expect(ask.ask?.target.tools).toEqual({
      search: true,
      image: false,
      research: false,
      filePaths: ["/tmp/paper.txt"],
    });

    const desk = parseHoldCall(
      JSON.stringify({
        kind: "desk",
        deskWords: ["list-loose"],
      }),
    );
    const studio = parseHoldCall(
      JSON.stringify({
        kind: "flow",
        flowWords: ["list-clips"],
      }),
    );
    const canvas = parseHoldCall(
      JSON.stringify({
        kind: "design",
        designWords: ["create", "Board"],
        designPrompt: "Make a board",
      }),
    );

    expect(desk.desk).toEqual({ name: "list-loose" });
    expect(studio.studio).toEqual({ name: "list-clips" });
    expect(canvas.designAction).toEqual({
      verb: "create",
      projectName: "Board",
      prompt: "Make a board",
    });
  });
});

describe("chooseHoldEndpoint", () => {
  test("uses the bridge Chrome instead of the inspect websocket", async () => {
    const endpoint = await chooseHoldEndpoint({}, async () => {
      return "http://127.0.0.1:9333";
    });

    expect(endpoint).toBe("http://127.0.0.1:9333");
  });

  test("uses an http port when a command names one", async () => {
    let started = false;
    const endpoint = await chooseHoldEndpoint({ debugPort: 9222 }, async () => {
      started = true;

      return "http://127.0.0.1:9333";
    });

    expect(endpoint).toBe("http://127.0.0.1:9222");
    expect(started).toBe(false);
    expect(endpoint.startsWith("ws://")).toBe(false);
  });
});

describe("sendHoldCall", () => {
  test("reads progress and the final reply from the open connection", async () => {
    const directory = await mkdtemp(join(tmpdir(), "chrome-hold-"));
    const socketPath = join(directory, "chrome.sock");
    const server = createServer(answer);
    const heard = new HeardProgress();

    await new Promise<void>(start);

    try {
      const socket = await openHoldSocket(socketPath);

      if (socket == null) {
        throw new Error("The hold socket did not open.");
      }

      const heldMessage = await sendHoldCall(
        socket,
        {
          prompt: "Reply with the two words morning light.",
          target: {},
          limits: { startNew: false },
        },
        heard,
      );

      expect(heard.lines).toEqual(["morning"]);
      expect(heldMessage).toEqual({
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

    function start(finish: () => void): void {
      server.listen(socketPath, finish);
    }

    function stop(finish: () => void): void {
      server.close(finish);
    }
  });
});

describe("hold addresses", () => {
  function createAskLine(limits: object): string {
    return JSON.stringify({
      prompt: "hello",
      target: {},
      limits: { startNew: true, ...limits },
    });
  }

  test("refuses a port outside 1 to 65535", () => {
    expect(() => parseHeldAsk(createAskLine({ debugPort: 70_000 }))).toThrow(
      "outside 1 to 65535",
    );
    expect(() => parseHeldAsk(createAskLine({ debugPort: 0 }))).toThrow(
      "outside 1 to 65535",
    );
  });

  test("refuses a CDP URL on another computer", () => {
    expect(() =>
      parseHeldAsk(createAskLine({ cdpUrl: "http://203.0.113.9:9222" })),
    ).toThrow();
    expect(() =>
      parseHoldCall(
        JSON.stringify({
          kind: "ask",
          address: { cdpUrl: "ws://203.0.113.9:9222" },
          ask: { prompt: "hello", target: {}, limits: { startNew: true } },
        }),
      ),
    ).toThrow();
  });

  test("keeps a local CDP URL", () => {
    const heldAsk = parseHeldAsk(
      createAskLine({ cdpUrl: "http://127.0.0.1:9333" }),
    );

    expect(heldAsk.limits.cdpUrl).toBe("http://127.0.0.1:9333");
  });
});

describe("parseHoldCall retry", () => {
  const savedChatId = "6a1f0c3e-1b2c-4d5e-8f90-123456789abc";

  test("reads the conversation id and the reply timeout", () => {
    const retryCall = parseHoldCall(
      JSON.stringify({
        kind: "retry",
        address: {},
        query: savedChatId,
        replyTimeoutMs: 60_000,
      }),
    );

    expect(retryCall.kind).toBe("retry");
    expect(retryCall.query).toBe(savedChatId);
    expect(retryCall.replyTimeoutMs).toBe(60_000);
  });

  test("refuses a retry without one whole conversation id", () => {
    const refusedQueries = [
      "",
      "  ",
      "local-chatgpt",
      "../x",
      savedChatId.toUpperCase(),
      42,
      null,
    ];

    for (const refusedQuery of refusedQueries) {
      const retryLine = JSON.stringify({
        kind: "retry",
        address: {},
        query: refusedQuery,
      });

      expect(() => parseHoldCall(retryLine)).toThrow(
        "Chrome hold received a retry without a conversation id.",
      );
    }
  });
});

describe("parseHoldCall reply-status", () => {
  const savedChatId = "6a1f0c3e-1b2c-4d5e-8f90-123456789abc";

  test("reads the conversation id of a wait", () => {
    const waitCall = parseHoldCall(
      JSON.stringify({ kind: "reply-status", address: {}, query: savedChatId }),
    );

    expect(waitCall.kind).toBe("reply-status");
    expect(waitCall.query).toBe(savedChatId);
  });

  test("refuses a wait without one whole conversation id", () => {
    const refusedQueries = [
      "",
      "  ",
      "local-chatgpt",
      "../x",
      savedChatId.toUpperCase(),
      42,
      null,
    ];

    for (const refusedQuery of refusedQueries) {
      const waitLine = JSON.stringify({
        kind: "reply-status",
        address: {},
        query: refusedQuery,
      });

      expect(() => parseHoldCall(waitLine)).toThrow(
        "Chrome hold received a wait without a conversation id.",
      );
    }
  });
});

describe("createChromeHoldEnvironment", () => {
  test("drops the webhook address and keeps the rest", () => {
    const commandEnvironment = {
      PATH: "/usr/bin",
      BRIDGE_WEBHOOK_URL: "https://hooks.example.com/secret",
    };

    expect(createChromeHoldEnvironment(commandEnvironment)).toEqual({
      PATH: "/usr/bin",
    });
    expect(commandEnvironment.BRIDGE_WEBHOOK_URL).toBe(
      "https://hooks.example.com/secret",
    );
  });
});

describe("parseHoldCall dot", () => {
  test("reads a Dot queue call with the Chrome address", () => {
    const dotCall = parseHoldCall(
      JSON.stringify({
        kind: "dot",
        address: { debugPort: 9333, provider: "chatgpt" },
        dot: { name: "add", prompt: "Check the mail." },
      }),
    );

    expect(dotCall.kind).toBe("dot");
    expect(dotCall.address).toEqual({ debugPort: 9333, provider: "chatgpt" });
    expect(dotCall.dot).toEqual({ name: "add", prompt: "Check the mail." });
  });

  test.each([
    ["a path as the task id", { name: "status", task: "../../x" }],
    ["no action", undefined],
    ["an unknown action", { name: "explode" }],
  ])("refuses a Dot call with %s", (_caseName, badAction) => {
    const dotLine = JSON.stringify({
      kind: "dot",
      address: {},
      dot: badAction,
    });

    expect(() => parseHoldCall(dotLine)).toThrow();
  });

  test("refuses a Dot call that names a Chrome that is not on this computer", () => {
    const dotLine = JSON.stringify({
      kind: "dot",
      address: { cdpUrl: "http://example.com:9333" },
      dot: { name: "list" },
    });

    expect(() => parseHoldCall(dotLine)).toThrow("not on this computer");
  });
});

// Stands in for one Chrome. It keeps its address each time a command uses it.
class AddressedChrome extends HoldingBrowser {
  leave: () => void = function stayConnected() {};
  private readonly address: string;
  private readonly usedAddresses: string[];

  constructor(address: string, usedAddresses: string[]) {
    super();
    this.address = address;
    this.usedAddresses = usedAddresses;
  }

  override async focusOpenPage(): Promise<ChromeTab | null> {
    this.usedAddresses.push(this.address);

    return null;
  }

  override onDisconnected(listener: () => void): void {
    this.leave = listener;
  }
}

describe("ChromeHold with more than one Chrome", () => {
  const firstChrome = "http://127.0.0.1:9441";
  const secondChrome = "http://127.0.0.1:9442";

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function watchChromes() {
    const connectedChromes: AddressedChrome[] = [];
    const usedAddresses: string[] = [];

    vi.spyOn(PlaywrightChromeController, "connect").mockImplementation(
      async function connectFakeChrome(settings) {
        const chrome = new AddressedChrome(
          settings.cdpUrl ?? "",
          usedAddresses,
        );

        connectedChromes.push(chrome);

        return chrome as unknown as PlaywrightChromeController;
      },
    );

    const hold = new ChromeHold(Object.create(DotQueueRunner.prototype));

    // A retry only looks for an open tab, so it shows which Chrome was used.
    async function useChrome(address: HoldAddress): Promise<void> {
      await expect(
        hold.runHoldCall({
          kind: "retry",
          address,
          query: "6a1f0c3e-1b2c-4d5e-8f90-123456789abc",
        }),
      ).rejects.toThrow("No open tab shows this conversation.");
    }

    return { connectedChromes, usedAddresses, useChrome };
  }

  test("each command uses the Chrome it names", async () => {
    const chromes = watchChromes();

    await chromes.useChrome({ cdpUrl: firstChrome });
    await chromes.useChrome({ debugPort: 9442 });
    await chromes.useChrome({ cdpUrl: firstChrome });

    expect(chromes.usedAddresses).toEqual([
      firstChrome,
      secondChrome,
      firstChrome,
    ]);
  });

  test("commands that name the same Chrome share one connection", async () => {
    const chromes = watchChromes();

    await Promise.all([
      chromes.useChrome({ cdpUrl: firstChrome }),
      chromes.useChrome({ debugPort: 9441 }),
      chromes.useChrome({ cdpUrl: `${firstChrome}/` }),
    ]);

    expect(chromes.connectedChromes).toHaveLength(1);
  });

  test("only the Chrome that closed is connected again", async () => {
    const chromes = watchChromes();

    await chromes.useChrome({ cdpUrl: firstChrome });
    await chromes.useChrome({ cdpUrl: secondChrome });
    chromes.connectedChromes[0]?.leave();
    await chromes.useChrome({ cdpUrl: firstChrome });
    await chromes.useChrome({ cdpUrl: secondChrome });

    expect(chromes.connectedChromes).toHaveLength(3);
  });
});

describe("ChromeHold dot calls", () => {
  test("answers a Dot call from the queue without opening Chrome", async () => {
    const askedActions: string[] = [];
    const queue = Object.create(DotQueueRunner.prototype) as DotQueueRunner;

    queue.answerDotCall = async function answerFromMemory(action) {
      askedActions.push(action.name);

      return { tasks: [] };
    };

    const hold = new ChromeHold(queue);
    // No Chrome listens on this port, so a call that opened one would fail.
    const answer = await hold.runHoldCall({
      kind: "dot",
      address: { debugPort: 1 },
      dot: { name: "list" },
    });

    expect(answer).toEqual({ tasks: [] });
    expect(askedActions).toEqual(["list"]);
  });

  test("refuses a Dot call that has no action", async () => {
    const hold = new ChromeHold(Object.create(DotQueueRunner.prototype));

    await expect(
      hold.runHoldCall({ kind: "dot", address: {} }),
    ).rejects.toThrow("Dot call it could not read");
  });
});
