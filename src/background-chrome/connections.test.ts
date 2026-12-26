import { afterEach, describe, expect, test, vi } from "vitest";
import type { ChromeAddress } from "@/background-chrome/call.ts";
import {
  BackgroundChrome,
  chooseChromeEndpoint,
} from "@/background-chrome/connections.ts";
import { DotQueueRunner } from "@/background-chrome/dot/queue-runner.ts";
import { PlaywrightChromeController } from "@/browser/attach-chrome.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { HoldingBrowser } from "@/chat/holding-browser.ts";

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
