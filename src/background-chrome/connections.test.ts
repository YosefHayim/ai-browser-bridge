import { setTimeout } from "node:timers/promises";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { ChromeAddress } from "@/background-chrome/call.ts";
import {
  BackgroundChrome,
  chooseChromeEndpoint,
} from "@/background-chrome/connections.ts";
import { DotQueueRunner } from "@/background-chrome/dot/queue-runner.ts";
import { PlaywrightChromeController } from "@/browser/attach-chrome.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { FakeChrome } from "@/chat/fake-chrome.ts";

describe("chooseChromeEndpoint", () => {
  test("uses the bridge Chrome instead of the inspect websocket", async () => {
    const endpoint = await chooseChromeEndpoint({}, async () => {
      return "http://127.0.0.1:9333";
    });

    expect(endpoint).toBe("http://127.0.0.1:9333");
  });

  test("uses an http port when a command names one", async () => {
    let started = false;
    const endpoint = await chooseChromeEndpoint(
      { debugPort: 9222 },
      async () => {
        started = true;

        return "http://127.0.0.1:9333";
      },
    );

    expect(endpoint).toBe("http://127.0.0.1:9222");
    expect(started).toBe(false);
    expect(endpoint.startsWith("ws://")).toBe(false);
  });
});

// Stands in for one Chrome. It keeps its address each time a command uses it.
class AddressedChrome extends FakeChrome {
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

describe("BackgroundChrome with more than one Chrome", () => {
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

    const backgroundChrome = new BackgroundChrome(
      Object.create(DotQueueRunner.prototype),
    );

    // A retry only looks for an open tab, so it shows which Chrome was used.
    async function useChrome(address: ChromeAddress): Promise<void> {
      await expect(
        backgroundChrome.runCall({
          kind: "retry",
          address,
          conversationId: "6a1f0c3e-1b2c-4d5e-8f90-123456789abc",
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

describe("Dot and an ask to ChatGPT at the same time", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Both start on ChatGPT's home page, so together they could take one tab.
  test("the ask waits until Dot has its tab", async () => {
    const steps: string[] = [];

    class SlowDotChrome extends FakeChrome {
      override async openSeparatePage(): Promise<ChromeTab> {
        steps.push("Dot starts to open its tab");
        await setTimeout(50);
        steps.push("Dot is done");

        throw new Error("The test stops Dot here.");
      }

      override async focusOpenPage(): Promise<ChromeTab | null> {
        steps.push("the ask looks for its tab");

        return null;
      }
    }

    vi.spyOn(PlaywrightChromeController, "connect").mockResolvedValue(
      new SlowDotChrome() as unknown as PlaywrightChromeController,
    );

    const backgroundChrome = new BackgroundChrome(
      Object.create(DotQueueRunner.prototype),
    );
    const address = { cdpUrl: "http://127.0.0.1:9441" };

    await Promise.allSettled([
      backgroundChrome.openDotTab(address),
      backgroundChrome.runCall({
        kind: "retry",
        address,
        conversationId: "6a1f0c3e-1b2c-4d5e-8f90-123456789abc",
      }),
    ]);

    expect(steps).toEqual([
      "Dot starts to open its tab",
      "Dot is done",
      "the ask looks for its tab",
    ]);
  });
});

describe("BackgroundChrome dot calls", () => {
  test("answers a Dot call from the queue without opening Chrome", async () => {
    const askedActions: string[] = [];
    const queue = Object.create(DotQueueRunner.prototype) as DotQueueRunner;

    queue.answerDotCall = async function answerFromMemory(action) {
      askedActions.push(action.name);

      return { tasks: [] };
    };

    const backgroundChrome = new BackgroundChrome(queue);
    // No Chrome listens on this port, so a call that opened one would fail.
    const answer = await backgroundChrome.runCall({
      kind: "dot",
      address: { debugPort: 1 },
      dot: { name: "list" },
    });

    expect(answer).toEqual({ tasks: [] });
    expect(askedActions).toEqual(["list"]);
  });
});
