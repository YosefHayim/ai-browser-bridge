// Hears what Dot's page says over its websocket: a live status of the turn, and
// a heartbeat every couple of seconds for as long as Dot works. While Dot is
// idle the page only cycles between an "attaching" status and a live error.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyClock } from "@/common/wait-clock.ts";
import {
  DOT_SOCKET_HOST,
  type DotFrameHearing,
  type DotLiveTurn,
  type DotTurnStatus,
  parseDotFrame,
} from "@/providers/chatgpt/dot-live-state.ts";

// One thing the page's websocket said about Dot, kept in order: a turn status
// or a heartbeat. The same signal twice in a row is kept once. A number counts
// every status and heartbeat heard, so "after we sent" is a number that is
// higher than the one at the moment of sending.
export type DotSignal = DotTurnStatus | "heartbeat";

export interface DotStatusChange {
  sequence: number;
  at: number;
  signal: DotSignal;
}

const largestChangeCount = 1_000;

// Listens to the page's websocket for Dot's room. Frames of any kind prove the
// socket is alive. Only statuses, live errors and heartbeats of the room are
// signals.
export class DotLiveWatcher {
  private readonly tab: ChromeTab;
  private readonly roomId: string;
  private readonly clock: ReplyClock;
  private stopListening: (() => void) | null = null;
  sequence = 0;
  frameCount = 0;
  lastFrameAt: number;
  listeningSince: number;
  lastHeartbeatAt: number | null = null;
  latestTurn: DotLiveTurn | null = null;
  readonly changes: DotStatusChange[] = [];

  constructor(tab: ChromeTab, roomId: string, clock: ReplyClock) {
    this.tab = tab;
    this.roomId = roomId;
    this.clock = clock;
    this.lastFrameAt = clock.now();
    this.listeningSince = clock.now();
  }

  // Call it before the page opens its sockets.
  start(): void {
    const tab = this.tab;

    if (tab.onWebSocketFrame == null) {
      throw new Error("This Chrome tab cannot listen to Dot's websocket.");
    }

    const watcher = this;

    this.lastFrameAt = this.clock.now();
    this.listeningSince = this.clock.now();
    this.stopListening = tab.onWebSocketFrame(
      DOT_SOCKET_HOST,
      function hearFrame(frame) {
        watcher.hearFrame(frame);
      },
    );
  }

  stop(): void {
    if (this.stopListening == null) {
      return;
    }

    this.stopListening();
    this.stopListening = null;
  }

  // A reload opens new sockets, so the listener is made again before it.
  restart(): void {
    this.stop();
    this.start();
  }

  private hearFrame(frame: Parameters<typeof parseDotFrame>[0]): void {
    this.lastFrameAt = this.clock.now();
    this.frameCount += 1;

    for (const hearing of parseDotFrame(frame, this.roomId)) {
      this.hearEvent(hearing);
    }
  }

  private hearEvent(hearing: DotFrameHearing): void {
    this.sequence += 1;

    if (hearing.kind == "heartbeat") {
      this.lastHeartbeatAt = this.clock.now();
      this.keepSignal("heartbeat");

      return;
    }

    this.latestTurn = hearing.turn;
    this.keepSignal(hearing.turn.turnStatus);
  }

  private keepSignal(signal: DotSignal): void {
    const lastChange = this.changes[this.changes.length - 1];
    const isNewSignal = lastChange == null || lastChange.signal != signal;

    if (isNewSignal == false) {
      return;
    }

    this.changes.push({
      sequence: this.sequence,
      at: this.clock.now(),
      signal,
    });

    if (this.changes.length > largestChangeCount) {
      this.changes.shift();
    }
  }
}
