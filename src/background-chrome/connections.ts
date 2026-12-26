// Keeps one connection to the bridge Chrome open for later commands.
// That Chrome is a separate profile, so a new command does not ask for permission.
// Calls for different sites run at the same time; calls for one site wait their turn.
// A new ChatGPT ask in its own tab passes its turn once ChatGPT names its chat.

import type {
  BackgroundChromeCall,
  ChromeAddress,
} from "@/background-chrome/call.ts";
import {
  chooseDotPacingMilliseconds,
  DotQueueRunner,
  getDotQueueFolder,
} from "@/background-chrome/dot/queue-runner.ts";
import { runBackgroundChromeCall } from "@/background-chrome/run-call.ts";
import { SiteLanes } from "@/background-chrome/site-lanes.ts";
import {
  type AttachedChrome,
  PlaywrightChromeController,
} from "@/browser/attach-chrome.ts";
import {
  BRIDGE_DEBUG_PORT,
  openBridgeChrome,
} from "@/browser/bridge-chrome.ts";
import { defaultDotTaskTimeoutMilliseconds } from "@/chat/dot/run-task.ts";
import { type DotSession, openDotSession } from "@/chat/dot/session.ts";
import type { ReplyListener } from "@/chat/reply-listener.ts";
import { realReplyClock } from "@/common/wait-clock.ts";
import { getSiteByName } from "@/providers/sites/site-by-name.ts";

const connectWaitMilliseconds = 120_000;
// At most this many new ChatGPT asks reply in their own tabs at once.
const askTabLimit = 3;

export class BackgroundChrome {
  // One connection per Chrome, by its address.
  private readonly connectingBrowsers = new Map<
    string,
    Promise<AttachedChrome>
  >();
  private readonly siteLanes = new SiteLanes(askTabLimit);
  readonly dotQueue: DotQueueRunner;

  // The Dot queue runs in this process. A test passes a runner of its own.
  constructor(dotQueue?: DotQueueRunner) {
    this.dotQueue = dotQueue ?? this.createDotQueue();
  }

  async runCall(
    call: BackgroundChromeCall,
    listener?: ReplyListener,
    pauseSignal?: AbortSignal,
  ): Promise<unknown> {
    // Queue calls are answered from memory and the queue's files. They take no
    // lane and open no Chrome, so a waiting command never queues behind a task.
    if (call.kind == "dot") {
      return await this.dotQueue.answerDotCall(call.dot, call.address);
    }

    const usesSeparateTab =
      call.kind == "ask" && call.ask.limits.separateTab == true;
    const turn = await this.siteLanes.takeTurn(
      chooseSiteLane(call),
      usesSeparateTab,
    );

    try {
      const browser = await this.openBrowser(call.address);

      return await runBackgroundChromeCall(browser, call, {
        listener,
        pauseSignal,
        passTurn: turn.passTurn,
      });
    } finally {
      turn.finish();
    }
  }

  // The queue sends one task at a time. Opening Dot's tab and typing take the
  // ChatGPT lane for those short steps only. The long wait for Dot holds no lane.
  private createDotQueue(): DotQueueRunner {
    const backgroundChrome = this;

    return new DotQueueRunner(getDotQueueFolder(), {
      clock: realReplyClock,
      timeoutMs: defaultDotTaskTimeoutMilliseconds,
      choosePacingMilliseconds: chooseDotPacingMilliseconds,
      async openSession(address) {
        return await backgroundChrome.openDotTab(address);
      },
    });
  }

  // Dot's tab starts on ChatGPT's home page, where an ask could take it. So it
  // opens while no ask to ChatGPT is choosing a tab.
  async openDotTab(address: ChromeAddress): Promise<DotSession> {
    const siteLanes = this.siteLanes;

    async function sendInChatGptLane(
      sendWork: () => Promise<void>,
    ): Promise<void> {
      const sendTurn = await siteLanes.takeTurn("chatgpt", false);

      try {
        await sendWork();
      } finally {
        sendTurn.finish();
      }
    }

    const openTurn = await siteLanes.takeTurn("chatgpt", false);

    try {
      const browser = await this.openBrowser(address);

      return await openDotSession(browser, sendInChatGptLane, realReplyClock);
    } finally {
      openTurn.finish();
    }
  }

  // Calls for one Chrome that arrive together share one connect, so it opens once.
  private async openBrowser(address: ChromeAddress): Promise<AttachedChrome> {
    const chromeUrl = getChromeUrl(address);
    let connectingBrowser = this.connectingBrowsers.get(chromeUrl);

    if (connectingBrowser == null) {
      connectingBrowser = this.connectBrowser(address);
      this.connectingBrowsers.set(chromeUrl, connectingBrowser);
    }

    try {
      return await connectingBrowser;
    } catch (error) {
      this.connectingBrowsers.delete(chromeUrl);
      throw error;
    }
  }

  private async connectBrowser(
    address: ChromeAddress,
  ): Promise<AttachedChrome> {
    const endpoint = await chooseChromeEndpoint(address);
    const browser = await PlaywrightChromeController.connect({
      cdpUrl: endpoint,
      connectTimeoutMs: connectWaitMilliseconds,
    });

    // A closed Chrome leaves a dead handle. The next call connects again.
    browser.onDisconnected(() => {
      this.connectingBrowsers.delete(getChromeUrl(address));
    });

    return browser;
  }
}

// One written form per Chrome, so "--debug-port 9333", its web address and no
// address at all all mean the bridge Chrome.
function getChromeUrl(address: ChromeAddress): string {
  if (address.cdpUrl != null) {
    return new URL(address.cdpUrl).href;
  }

  const debugPort = address.debugPort ?? BRIDGE_DEBUG_PORT;

  return new URL(`http://127.0.0.1:${debugPort}`).href;
}

// Flow and Design have their own tabs. Every chat call uses its site's tab.
function chooseSiteLane(call: BackgroundChromeCall): string {
  if (call.kind == "flow") {
    return "flow";
  }

  if (call.kind == "design") {
    return "design";
  }

  return getSiteByName(call.address.provider).id;
}

export async function chooseChromeEndpoint(
  address: ChromeAddress,
  startBridge: () => Promise<string> = openBridgeChrome,
): Promise<string> {
  if (address.cdpUrl != null) {
    return address.cdpUrl;
  }

  if (address.debugPort != null) {
    return `http://127.0.0.1:${address.debugPort}`;
  }

  return await startBridge();
}
