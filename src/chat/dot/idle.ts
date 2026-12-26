// Waits until Dot is free, and says from the live status whether a turn runs.

import type { ReplyClock } from "@/common/wait-clock.ts";
import type { DotLiveTurn } from "@/providers/chatgpt/dot-live-state.ts";
import type { DotLiveWatcher } from "./live-watcher.ts";
import {
  type DotSession,
  largestReloadCount,
  reloadDotPage,
  SILENT_SOCKET_MILLISECONDS,
  WAIT_POLL_MILLISECONDS,
} from "./session.ts";

// A heartbeat comes every couple of seconds while Dot works. A minute without
// one means Dot does not work.
export const QUIET_HEARTBEAT_MILLISECONDS = 60_000;
const IDLE_WAIT_MILLISECONDS = 10 * 60_000;

// Waits until Dot is free, so a task is never sent while Dot works on something
// else. Dot is free when no heartbeat came for a minute and its latest status
// is not a turn in progress. A status that is still attaching, and a live
// error, mean no turn. "unknown" means no frame of a known kind was heard for
// the whole wait.
export async function waitUntilDotIdle(
  session: DotSession,
  clock: ReplyClock,
): Promise<"idle" | "busy" | "unknown"> {
  const startedAt = clock.now();
  const deadline = startedAt + IDLE_WAIT_MILLISECONDS;
  const watcher = session.watcher;
  let reloadCount = 0;

  while (clock.now() < deadline) {
    const hasHeardKnownFrame = watcher.sequence > 0;
    const latestTurn = watcher.latestTurn;
    const isTurnInProgress = latestTurn != null && isTurnRunning(latestTurn);
    const quietSince = pickQuietSince(watcher);
    const isQuietLongEnough =
      clock.now() - quietSince >= QUIET_HEARTBEAT_MILLISECONDS;

    if (hasHeardKnownFrame && isTurnInProgress == false && isQuietLongEnough) {
      return "idle";
    }

    const silentFor = clock.now() - watcher.lastFrameAt;
    const isSocketSilent = silentFor >= SILENT_SOCKET_MILLISECONDS;
    const canReload = reloadCount < largestReloadCount;

    if (isSocketSilent && canReload) {
      reloadCount += 1;
      await reloadDotPage(session);
    }

    await clock.pause(WAIT_POLL_MILLISECONDS);
  }

  if (watcher.sequence == 0) {
    return "unknown";
  }

  return "busy";
}

// The moment of the last heartbeat, or when we began to listen if none came.
function pickQuietSince(
  watcher: Pick<DotLiveWatcher, "lastHeartbeatAt" | "listeningSince">,
): number {
  return Math.max(watcher.lastHeartbeatAt ?? 0, watcher.listeningSince);
}

export function isTurnRunning(liveTurn: DotLiveTurn): boolean {
  const isInProgress = liveTurn.turnStatus == "in_progress";
  const isFlaggedActive = liveTurn.isActive == true;

  return isInProgress || isFlaggedActive;
}
