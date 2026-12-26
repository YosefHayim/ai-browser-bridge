// Takes one task from start to end in Dot and saves each step in the queue. It
// holds the Dot tab while there is work. When the next task may start is the
// queue runner's job.

import type { ChromeAddress } from "@/background-chrome/call.ts";
import type { DotQueue } from "@/background-chrome/dot/queue.ts";
import type { DotTask } from "@/background-chrome/dot/task.ts";
import { waitUntilDotIdle } from "@/chat/dot/idle.ts";
import {
  runDotTask,
  sendNotConfirmedError,
  watchDotTask,
} from "@/chat/dot/run-task.ts";
import { closeDotSession, type DotSession } from "@/chat/dot/session.ts";
import type { DotRunSettings, DotTaskEnding } from "@/chat/dot/turn-end.ts";
import type { ReplyClock } from "@/common/wait-clock.ts";

const PACING_CHECK_MILLISECONDS = 5_000;

export interface DotRunnerTools {
  clock: ReplyClock;
  timeoutMs: number;
  choosePacingMilliseconds(): number;
  // Opens Dot in a tab of its own, with the live status listener started.
  openSession(address: ChromeAddress): Promise<DotSession>;
}

export class DotTaskRunner {
  private readonly tools: DotRunnerTools;
  private session: DotSession | null = null;

  constructor(tools: DotRunnerTools) {
    this.tools = tools;
  }

  async finishWorkingTask(queue: DotQueue): Promise<void> {
    // A paused queue touches nothing, so a status call on it opens no page.
    // Resume watches the working task again.
    if (queue.getSettings().isPaused) {
      return;
    }

    const task = queue.findWorkingTask();

    if (task == null) {
      return;
    }

    const session = await this.ensureSession(queue);
    const knownMessage: { ourMessageId?: string; sentAt?: number } = {};

    if (task.progress.ourMessageId != null) {
      knownMessage.ourMessageId = task.progress.ourMessageId;
    }

    if (task.times.sentAt != null) {
      knownMessage.sentAt = task.times.sentAt;
    }

    const ending = await watchDotTask(
      session,
      task.prompt,
      knownMessage,
      this.createRunSettings(),
    );

    await this.recordEnding(queue, task.id, ending);
  }

  // Returns false when the queue must stop: it was paused or the task failed.
  async sendQueuedTask(queue: DotQueue, task: DotTask): Promise<boolean> {
    const isPacingOver = await this.waitForPacing(queue, task.id);

    if (isPacingOver == false) {
      return true;
    }

    const session = await this.ensureSession(queue);
    const isDotFree = await this.pauseUnlessDotIsFree(queue, session);

    if (isDotFree == false) {
      return false;
    }

    // The task may have been removed, or the queue paused, while Dot was busy.
    const isStillQueued = queue.getTask(task.id)?.status == "queued";
    const isQueuePaused = queue.getSettings().isPaused;

    if (isStillQueued == false) {
      return true;
    }

    if (isQueuePaused) {
      return false;
    }

    const ending = await this.sendAndWatch(queue, session, task);

    return await this.recordEnding(queue, task.id, ending);
  }

  async closeSession(): Promise<void> {
    const openSession = this.session;

    this.session = null;

    if (openSession != null) {
      await closeDotSession(openSession);
    }
  }

  private async pauseUnlessDotIsFree(
    queue: DotQueue,
    session: DotSession,
  ): Promise<boolean> {
    const idleStatus = await waitUntilDotIdle(session, this.tools.clock);

    if (idleStatus == "busy") {
      await queue.pause(
        "Dot stayed busy with its own work, so nothing was sent. Run bridge dot resume to try again.",
      );

      return false;
    }

    if (idleStatus == "unknown") {
      await queue.pause(
        "Dot's live status was not heard, so the bridge cannot tell when Dot is free. Run bridge dot resume to try again.",
      );

      return false;
    }

    return true;
  }

  private async sendAndWatch(
    queue: DotQueue,
    session: DotSession,
    task: DotTask,
  ): Promise<DotTaskEnding> {
    try {
      return await runDotTask(
        session,
        task.prompt,
        {
          beforeSend: function saveSending() {
            return queue.markSending(task.id);
          },
          afterOurMessage: function saveWorking(ourMessageId) {
            return queue.markWorking(task.id, ourMessageId);
          },
        },
        this.createRunSettings(),
      );
    } catch (error: unknown) {
      // A task that was never sent stays queued, and a working task is watched
      // again after resume. Only a send that was not confirmed ends here.
      const isSendUnconfirmed = queue.getTask(task.id)?.status == "sending";

      if (isSendUnconfirmed == false) {
        throw error;
      }

      return { kind: "failed", error: sendNotConfirmedError };
    }
  }

  // A task that ended sets the pause before the next one. A failed task also
  // pauses the queue, so nothing is sent until the owner has seen it.
  private async recordEnding(
    queue: DotQueue,
    taskId: string,
    ending: DotTaskEnding,
  ): Promise<boolean> {
    const pacing = this.tools.choosePacingMilliseconds();

    if (ending.kind == "done") {
      await queue.markDone(taskId, ending.answer);
      await queue.setNextSendAt(this.tools.clock.now() + pacing);

      return true;
    }

    await queue.markFailed(taskId, ending.error);
    await queue.setNextSendAt(this.tools.clock.now() + pacing);
    await queue.pause(
      `Dot task ${taskId} failed: ${ending.error} Run bridge dot resume to go on with the next task.`,
    );

    return false;
  }

  // Returns false when the task was removed or the queue paused during the wait.
  private async waitForPacing(
    queue: DotQueue,
    taskId: string,
  ): Promise<boolean> {
    while (true) {
      const settings = queue.getSettings();
      const nextSendAt = settings.nextSendAt;

      if (nextSendAt == null) {
        return true;
      }

      const waitLeft = nextSendAt - this.tools.clock.now();
      const isPacingOver = waitLeft <= 0;

      if (isPacingOver) {
        return true;
      }

      const isStillQueued = queue.getTask(taskId)?.status == "queued";

      if (isStillQueued == false || settings.isPaused) {
        return false;
      }

      await this.tools.clock.pause(
        Math.min(waitLeft, PACING_CHECK_MILLISECONDS),
      );
    }
  }

  private async ensureSession(queue: DotQueue): Promise<DotSession> {
    if (this.session != null) {
      return this.session;
    }

    this.session = await this.tools.openSession(queue.getSettings().address);

    return this.session;
  }

  private createRunSettings(): DotRunSettings {
    return { clock: this.tools.clock, timeoutMs: this.tools.timeoutMs };
  }
}
