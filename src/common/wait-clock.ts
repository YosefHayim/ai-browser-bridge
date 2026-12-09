// The clock a wait reads and pauses on. Tests pass a stepped clock, so a
// wait that takes minutes runs at once.

import { setTimeout as pauseFor } from "node:timers/promises";

export interface ReplyClock {
  now(): number;
  pause(milliseconds: number, stopSignal?: AbortSignal): Promise<void>;
}

export const realReplyClock: ReplyClock = {
  now() {
    return Date.now();
  },
  async pause(milliseconds, stopSignal) {
    if (stopSignal == null) {
      await pauseFor(milliseconds);
      return;
    }

    await pauseFor(milliseconds, undefined, { signal: stopSignal });
  },
};
