// A Dot page and a clock for tests. The page answers the reads of the real
// code (the room list, the message list), takes typed prompts, and plays frames
// on its websocket. Time moves only when the code under test pauses, and every
// event scheduled for a moment runs when the clock gets there. So a task that
// takes an hour runs at once, and a test can say what happens between two
// reads.

import { createIdleTab } from "@/browser/idle-tab.ts";
import type {
  ChromeTab,
  StopListening,
  WebSocketFrame,
} from "@/browser/playwright-tab.ts";
import { DotLiveWatcher } from "@/chat/dot/live-watcher.ts";
import type { DotSession } from "@/chat/dot/session.ts";
import type { ReplyClock } from "@/common/wait-clock.ts";
import type {
  ChatGptAttempt,
  ChatGptCall,
} from "@/providers/chatgpt/chatgpt-api.ts";
import {
  createApiMessage,
  createAttachingFrame,
  createCompletedFrame,
  createHeartbeatFrame,
  createInProgressFrame,
  createLiveErrorFrame,
  createUsageFrame,
  type TestApiMessage,
  testDotIds,
} from "@/providers/chatgpt/dot-test-frames.ts";

export const testStartTime = Date.parse("2026-12-09T12:00:00.000Z");
const messagesPerPage = 32;

interface ScheduledEvent {
  at: number;
  order: number;
  run(): void;
}

export class SteppedDotClock implements ReplyClock {
  currentTime = testStartTime;
  readonly pauses: number[] = [];
  // While a gate is set, a pause waits for it. A test uses it to look at the
  // background process's answers in the middle of a task.
  pauseGate: Promise<void> | null = null;
  // Told of every pause, so a test can see what the page was doing during it.
  onPause: (() => void) | null = null;
  private readonly events: ScheduledEvent[] = [];
  private eventCount = 0;

  now(): number {
    return this.currentTime;
  }

  scheduleAt(at: number, run: () => void): void {
    this.eventCount += 1;
    this.events.push({ at, order: this.eventCount, run });
  }

  async pause(milliseconds: number, stopSignal?: AbortSignal): Promise<void> {
    if (stopSignal != null) {
      return new Promise<void>(function neverEnd() {});
    }

    if (this.pauseGate != null) {
      await this.pauseGate;
    }

    this.onPause?.();
    this.pauses.push(milliseconds);

    const target = this.currentTime + milliseconds;

    this.runEventsUntil(target);
    this.currentTime = target;
  }

  private runEventsUntil(target: number): void {
    while (true) {
      const dueEvents = this.events
        .filter(function isDue(event) {
          return event.at <= target;
        })
        .sort(function compareDueEvents(first, second) {
          if (first.at != second.at) {
            return first.at - second.at;
          }

          return first.order - second.order;
        });
      const nextEvent = dueEvents[0];

      if (nextEvent == null) {
        return;
      }

      this.events.splice(this.events.indexOf(nextEvent), 1);
      this.currentTime = Math.max(this.currentTime, nextEvent.at);
      nextEvent.run();
    }
  }
}

export type ScriptedSendReaction = (
  world: ScriptedDotWorld,
  prompt: string,
) => void;

export class ScriptedDotWorld {
  readonly clock = new SteppedDotClock();

  constructor() {
    this.clock.onPause = () => {
      if (this.isInLane) {
        this.hasWaitedInLane = true;
      }
    };
  }

  readonly apiMessages: TestApiMessage[] = [];
  readonly typedPrompts: string[] = [];
  readonly clickTimes: number[] = [];
  readonly visitedUrls: string[] = [];
  startedListenerCount = 0;
  readonly activeListeners = new Set<(frame: WebSocketFrame) => void>();
  listCallCount = 0;
  // Called with the number of the message-list call about to be answered.
  beforeListCall: ((callNumber: number) => void) | null = null;
  // Answers for the next message-list calls, before the room answers again.
  readonly listAttempts: ChatGptAttempt[] = [];
  // Runs when the Send button is clicked. The default puts our message in the room.
  onSend: ScriptedSendReaction = function showOurMessage(world, prompt) {
    world.addOurMessage(prompt);
  };
  // Makes the click throw, as a click that timed out after it landed.
  clickThrows = false;
  // A dead socket drops every frame until the page is reloaded.
  isSocketDead = false;
  // Runs when the page is opened again, as a reload does.
  onReload: (() => void) | null = null;
  // What the page did while the typing took the ChatGPT lane.
  isInLane = false;
  laneUseCount = 0;
  // True when the clock was paused while the typing held the lane.
  hasWaitedInLane = false;
  // What Dot's server would say now. A page that subscribes is told it at once.
  private serverFrame: string | null = null;
  private currentUrl = "https://chatgpt.com/";
  private messageCount = 0;
  private lastTypedPrompt = "";

  addOurMessage(words: string, atMilliseconds?: number): TestApiMessage {
    return this.addMessage(true, words, atMilliseconds);
  }

  addDotMessage(
    words: string,
    atMilliseconds?: number,
    metadata: Record<string, unknown> = {},
  ): TestApiMessage {
    return this.addMessage(false, words, atMilliseconds, metadata);
  }

  private addMessage(
    isOurs: boolean,
    words: string,
    atMilliseconds?: number,
    metadata: Record<string, unknown> = {},
  ): TestApiMessage {
    this.messageCount += 1;

    const message = createApiMessage(
      `message-${this.messageCount}`,
      isOurs,
      words,
      atMilliseconds ?? this.clock.now(),
      metadata,
    );

    this.apiMessages.push(message);

    return message;
  }

  sendFrame(frame: string): void {
    if (this.isSocketDead) {
      return;
    }

    for (const listener of [...this.activeListeners]) {
      listener(frame);
    }
  }

  sendInProgress(): void {
    this.serverFrame = createInProgressFrame(this.clock.now());
    this.sendFrame(this.serverFrame);
  }

  sendCompleted(): void {
    this.serverFrame = createCompletedFrame(this.clock.now());
    this.sendFrame(this.serverFrame);
  }

  // The page's socket sends a heartbeat every few seconds while Dot works.
  // The frames stop when Dot's work ends, so the end is the time to stop at.
  sendHeartbeats(fromMilliseconds: number, untilMilliseconds: number): void {
    const heartbeatGap = 10_000;

    for (
      let gap = fromMilliseconds;
      gap <= untilMilliseconds;
      gap += heartbeatGap
    ) {
      this.after(gap, () => this.sendFrame(createHeartbeatFrame()));
    }
  }

  // Frames of another kind arrive now and then, and prove the socket is alive.
  keepSocketAlive(untilMilliseconds: number): void {
    const frameGap = 30_000;

    for (let gap = frameGap; gap <= untilMilliseconds; gap += frameGap) {
      this.after(gap, () => this.sendFrame(createUsageFrame()));
    }
  }

  // Dot is idle: the page cycles between a status with no turn and a live
  // error, every fifteen seconds.
  cycleIdlePage(untilMilliseconds: number): void {
    const cycleGap = 15_000;

    for (let gap = 0; gap <= untilMilliseconds; gap += cycleGap) {
      this.after(gap, () => this.sendFrame(createAttachingFrame()));
      this.after(gap + 2_000, () => this.sendFrame(createLiveErrorFrame()));
    }
  }

  // Runs something this many milliseconds from now.
  after(milliseconds: number, run: () => void): void {
    this.clock.scheduleAt(this.clock.now() + milliseconds, run);
  }

  getVisitedUrlCount(): number {
    return this.visitedUrls.length;
  }

  createTab(): ChromeTab {
    const world = this;

    return createIdleTab({
      url() {
        return world.currentUrl;
      },
      async goto(url) {
        world.visitedUrls.push(url);
        world.currentUrl = url;
        world.isSocketDead = false;

        if (world.serverFrame != null) {
          world.sendFrame(world.serverFrame);
        }

        world.onReload?.();
      },
      async count() {
        return 1;
      },
      async fill(_selectors, prompt) {
        world.lastTypedPrompt = prompt;
        world.typedPrompts.push(prompt);

        return true;
      },
      async clickFirst() {
        world.clickTimes.push(world.clock.now());
        world.onSend(world, world.lastTypedPrompt);

        if (world.clickThrows) {
          throw new Error("The click timed out.");
        }

        return true;
      },
      async bringToFront() {},
      onWebSocketFrame(_socketHost, listener): StopListening {
        world.startedListenerCount += 1;
        world.activeListeners.add(listener);

        if (world.serverFrame != null && world.isSocketDead == false) {
          listener(world.serverFrame);
        }

        return function stopListening(): void {
          world.activeListeners.delete(listener);
        };
      },
      async evaluate<Argument, Expected>(
        browserFunction: (argument: Argument) => Expected | Promise<Expected>,
        argument?: Argument,
      ): Promise<Expected> {
        if (browserFunction.name == "getDotPageId") {
          return testDotIds.dotId as Expected;
        }

        if (browserFunction.name == "isHumanCheckShown") {
          return false as Expected;
        }

        if (browserFunction.name == "sendChatGptAttempt") {
          return world.answerApiCall(argument as ChatGptCall) as Expected;
        }

        return undefined as Expected;
      },
    });
  }

  // A session on this page. The watcher is the real one, and the lane step
  // notes that it ran while the lane was taken.
  createSession(): DotSession {
    const world = this;
    const tab = this.createTab();
    const watcher = new DotLiveWatcher(tab, testDotIds.roomId, this.clock);

    watcher.start();

    return {
      tab,
      room: {
        dotId: testDotIds.dotId,
        roomId: testDotIds.roomId,
        ownerAccountId: testDotIds.ownerAccountId,
      },
      pageUrl: `https://chatgpt.com/dots/${testDotIds.dotId}`,
      watcher,
      async sendInLane(sendWork) {
        world.isInLane = true;
        world.laneUseCount += 1;

        try {
          await sendWork();
        } finally {
          world.isInLane = false;
        }
      },
    };
  }

  private answerApiCall(call: ChatGptCall): ChatGptAttempt {
    const apiPath = call.apiPath;

    if (apiPath.startsWith("/backend-api/tbo")) {
      return this.answerJson({
        items: [
          {
            id: testDotIds.dotId,
            messaging_room_id: testDotIds.roomId,
            owner_account_user_id: testDotIds.ownerAccountId,
            aeon_kind: "orbit",
          },
        ],
      });
    }

    const roomPath = `/backend-api/messaging/rooms/${testDotIds.roomId}`;

    if (apiPath == roomPath) {
      return this.answerJson({ id: testDotIds.roomId });
    }

    if (apiPath.startsWith(`${roomPath}/messages`)) {
      return this.answerMessageList(apiPath);
    }

    return { kind: "answered", http: { status: 404, bodyText: "{}" } };
  }

  private answerMessageList(apiPath: string): ChatGptAttempt {
    this.listCallCount += 1;
    this.beforeListCall?.(this.listCallCount);

    const scriptedAttempt = this.listAttempts.shift();

    if (scriptedAttempt != null) {
      return scriptedAttempt;
    }

    const query = new URL(apiPath, "https://chatgpt.com").searchParams;
    const beforeId = query.get("before");
    let olderMessages = this.apiMessages;

    if (beforeId != null) {
      const beforeIndex = this.apiMessages.findIndex(
        function isBefore(message) {
          return message.id == beforeId;
        },
      );

      olderMessages = this.apiMessages.slice(0, Math.max(beforeIndex, 0));
    }

    const pageStart = Math.max(olderMessages.length - messagesPerPage, 0);
    const pageMessages = olderMessages.slice(pageStart);
    const firstMessage = pageMessages[0];
    let prevCursor: string | null = null;

    if (pageStart > 0 && firstMessage != null) {
      prevCursor = firstMessage.id;
    }

    return this.answerJson({
      items: pageMessages,
      prev_cursor: prevCursor,
      next_cursor: null,
    });
  }

  private answerJson(fields: unknown): ChatGptAttempt {
    return {
      kind: "answered",
      http: { status: 200, bodyText: JSON.stringify(fields) },
    };
  }
}
