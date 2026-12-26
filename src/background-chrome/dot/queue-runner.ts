// Sends the queued Dot tasks one at a time, and keeps watching until Dot has
// finished each one. It lives in the background Chrome process, which stays
// open between commands. The background process is the only writer of the
// queue, and only while this runner holds the runner lock.
//
// Rules that keep a task from being sent twice:
//  - "sending" is saved to disk before anything is typed into Dot.
//  - A send that is not confirmed ends the task as failed. It is never retried.
//  - After a restart the runner only keeps watching a working task. It sends
//    nothing new until a command adds a task, resumes the queue, or waits.
//  - A failed task pauses the queue. Resume goes on with the next task.
//  - After each task the runner waits a random 3 to 10 minutes before the next.

import { randomInt } from "node:crypto";
import { lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ChromeAddress } from "@/background-chrome/call.ts";
import type {
  AddedDotTaskAnswer,
  DotListAnswer,
  DotQueueAction,
  DotStatusAnswer,
} from "@/background-chrome/dot/call.ts";
import {
  DotQueue,
  type DotTask,
  type DotTaskStatus,
  prepareDotQueueFolder,
} from "@/background-chrome/dot/queue.ts";
import {
  type DotRunnerLock,
  getDotRunnerLockPath,
  takeDotRunnerLock,
} from "@/background-chrome/dot/runner-lock.ts";
import {
  closeDotSession,
  type DotRunSettings,
  type DotSession,
  type DotTaskEnding,
  pickTaskError,
  runDotTask,
  sendNotConfirmedError,
  waitUntilDotIdle,
  watchDotTask,
} from "@/chat/dot-task.ts";
import type { ReplyClock } from "@/common/wait-clock.ts";

const shortestPacingMilliseconds = 3 * 60_000;
const longestPacingMilliseconds = 10 * 60_000;
const PACING_CHECK_MILLISECONDS = 5_000;
const largestPromptStartCharacters = 80;

function createQueueBusyReason(folder: string): string {
  const lockPath = getDotRunnerLockPath(folder);

  return `Another background Chrome process is running the Dot queue. Try again in a moment. If no other background process runs, remove this lock file: ${lockPath}`;
}

export interface DotRunnerTools {
  clock: ReplyClock;
  timeoutMs: number;
  pickPacingMilliseconds(): number;
  // Opens Dot in a tab of its own, with the live status listener started.
  openSession(address: ChromeAddress): Promise<DotSession>;
}

export function getDotQueueFolder(): string {
  return join(homedir(), ".ai-browser-bridge", "dot-queue");
}

export function pickDotPacingMilliseconds(): number {
  return randomInt(shortestPacingMilliseconds, longestPacingMilliseconds + 1);
}

export class DotQueueRunner {
  private readonly folder: string;
  private readonly tools: DotRunnerTools;
  private queue: DotQueue | null = null;
  private lock: DotRunnerLock | null = null;
  private openingQueue: Promise<DotQueue | null> | null = null;
  private session: DotSession | null = null;
  private isRunning = false;
  private isRetired = false;
  // True from the moment a retire starts. A new call is told the queue is busy,
  // and the calls that already run are waited for.
  private isRetiring = false;
  private readonly callsInFlight = new Set<Promise<unknown>>();
  // False after a start, until a command adds a task, resumes, or waits.
  private canSendNew = false;
  private runningLoop: Promise<void> = Promise.resolve();
  private idleListener: (() => void) | null = null;

  constructor(folder: string, tools: DotRunnerTools) {
    this.folder = folder;
    this.tools = tools;
  }

  // The background process keeps running while a task is sent or watched, so it
  // is not replaced by a newer one in the middle of it.
  isBusy(): boolean {
    return this.isRunning;
  }

  onIdle(idleListener: () => void): void {
    this.idleListener = idleListener;
  }

  // Waits for the work that runs now. Tests use it.
  async waitForIdle(): Promise<void> {
    await this.runningLoop;
  }

  // Lets go of the lock so a newer background process can run the queue. It is
  // called only when the runner is not busy. A call that is in flight, such as
  // an add that is still taking the lock, ends first. Otherwise it would save a
  // task after the lock was given away.
  async retire(): Promise<void> {
    this.isRetiring = true;

    while (this.callsInFlight.size > 0 || this.openingQueue != null) {
      await Promise.allSettled([...this.callsInFlight, this.openingQueue]);
    }

    this.isRetired = true;
    this.queue = null;

    const heldLock = this.lock;

    this.lock = null;

    if (heldLock != null) {
      await heldLock.release();
    }
  }

  // On a start: keep watching a task that was working, and send nothing new.
  async resumeWatching(): Promise<void> {
    // A background process that never ran a Dot task has no folder, and takes
    // no lock.
    const hasQueueFolder = await isFolderThere(this.folder);

    if (hasQueueFolder == false) {
      return;
    }

    const queue = await this.openQueue();

    if (queue == null) {
      return;
    }

    this.kick();
  }

  async answerDotCall(
    action: DotQueueAction,
    address: ChromeAddress,
  ): Promise<unknown> {
    const call = this.answerOpenDotCall(action, address);

    this.callsInFlight.add(call);

    try {
      return await call;
    } finally {
      this.callsInFlight.delete(call);
    }
  }

  private async answerOpenDotCall(
    action: DotQueueAction,
    address: ChromeAddress,
  ): Promise<unknown> {
    const queue = await this.openQueue();

    if (queue == null) {
      const queueBusyReason = createQueueBusyReason(this.folder);

      if (action.name == "status") {
        const busyAnswer: DotStatusAnswer = {
          kind: "busy",
          reason: queueBusyReason,
        };

        return busyAnswer;
      }

      throw new Error(queueBusyReason);
    }

    switch (action.name) {
      case "add": {
        // A background process that gave the lock away must not save a task.
        if (this.isRetired) {
          throw new Error(createQueueBusyReason(this.folder));
        }

        const addedTask: AddedDotTaskAnswer = await queue.addTask(
          action.prompt,
          address,
        );

        this.allowSending();

        return addedTask;
      }
      case "status":
        this.allowSending();

        return createStatusAnswer(queue, action.task);
      case "list":
        return createListAnswer(queue);
      case "resume":
        await queue.resume();
        this.allowSending();

        return { queuePaused: false };
      case "remove":
        await queue.removeTask(action.task);

        return { removed: 1 };
      case "clear":
        return { cleared: await queue.clearEndedTasks() };
    }
  }

  private allowSending(): void {
    this.canSendNew = true;
    this.kick();
  }

  // The lock is taken with the queue. A queue that cannot be opened because a
  // live background process has the lock is null, and the call says the queue
  // is busy.
  private openQueue(): Promise<DotQueue | null> {
    if (this.isRetired || this.isRetiring) {
      return Promise.resolve(null);
    }

    if (this.queue != null) {
      return Promise.resolve(this.queue);
    }

    if (this.openingQueue == null) {
      this.openingQueue = this.takeLockAndOpenQueue();
    }

    return this.openingQueue;
  }

  private async takeLockAndOpenQueue(): Promise<DotQueue | null> {
    try {
      await prepareDotQueueFolder(this.folder);

      const lock = await takeDotRunnerLock(this.folder);

      if (lock == null) {
        return null;
      }

      this.lock = lock;

      try {
        this.queue = await DotQueue.open(this.folder, this.tools.clock);
      } catch (error: unknown) {
        // A background process that holds the lock and has no queue would block
        // every other background process until it exits.
        this.lock = null;
        await lock.release();
        throw error;
      }

      return this.queue;
    } finally {
      this.openingQueue = null;
    }
  }

  private kick(): void {
    const queue = this.queue;

    if (queue == null || this.isRunning || this.isRetiring) {
      return;
    }

    const runner = this;

    this.isRunning = true;
    this.runningLoop = this.runLoop(queue).finally(function becomeIdle() {
      runner.isRunning = false;
      runner.kickWhenWorkWaits(queue);
      runner.idleListener?.();
    });
  }

  // A task added while the loop was ending would otherwise wait for the next
  // command.
  private kickWhenWorkWaits(queue: DotQueue): void {
    const isQueuePaused = queue.getSettings().isPaused;
    const hasQueuedTask = queue.findNextQueuedTask() != null;
    const mustSend = this.canSendNew && hasQueuedTask && isQueuePaused == false;

    if (mustSend) {
      this.kick();
    }
  }

  private async runLoop(queue: DotQueue): Promise<void> {
    try {
      await this.finishWorkingTask(queue);
      await this.sendQueuedTasks(queue);
    } catch (error: unknown) {
      // The task keeps the status it has. A working task is watched again after
      // resume, and a queued task is sent then.
      await this.pauseAfterFailure(queue, pickTaskError(error));
    } finally {
      await this.closeSession();
    }
  }

  // A queue that cannot be saved leaves nothing more to do, and the background
  // process must not stop over it.
  private async pauseAfterFailure(
    queue: DotQueue,
    pauseReason: string,
  ): Promise<void> {
    try {
      await queue.pause(pauseReason);
    } catch {
      // The pause could not be saved. The queue stops without it.
    }
  }

  private async finishWorkingTask(queue: DotQueue): Promise<void> {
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

  private async sendQueuedTasks(queue: DotQueue): Promise<void> {
    while (this.canSendNew) {
      const isQueuePaused = queue.getSettings().isPaused;

      if (isQueuePaused) {
        return;
      }

      const task = queue.findNextQueuedTask();

      if (task == null) {
        return;
      }

      const canGoOn = await this.sendQueuedTask(queue, task);

      if (canGoOn == false) {
        return;
      }
    }
  }

  // Returns false when the queue must stop: it was paused or the task failed.
  private async sendQueuedTask(
    queue: DotQueue,
    task: DotTask,
  ): Promise<boolean> {
    const isPacingOver = await this.waitForPacing(queue, task.id);

    if (isPacingOver == false) {
      return true;
    }

    const session = await this.ensureSession(queue);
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

    // The task may have been removed, or the queue paused, while Dot was busy.
    const isStillQueued = queue.getTask(task.id)?.status == "queued";
    const isQueuePaused = queue.getSettings().isPaused;

    if (isStillQueued == false) {
      return true;
    }

    if (isQueuePaused) {
      return false;
    }

    let ending: DotTaskEnding;

    try {
      ending = await runDotTask(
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

      ending = { kind: "failed", error: sendNotConfirmedError };
    }

    return await this.recordEnding(queue, task.id, ending);
  }

  // A task that ended sets the pause before the next one. A failed task also
  // pauses the queue, so nothing is sent until the owner has seen it.
  private async recordEnding(
    queue: DotQueue,
    taskId: string,
    ending: DotTaskEnding,
  ): Promise<boolean> {
    const pacing = this.tools.pickPacingMilliseconds();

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

  private async closeSession(): Promise<void> {
    const openSession = this.session;

    this.session = null;

    if (openSession != null) {
      await closeDotSession(openSession);
    }
  }

  private createRunSettings(): DotRunSettings {
    return { clock: this.tools.clock, timeoutMs: this.tools.timeoutMs };
  }
}

async function isFolderThere(folder: string): Promise<boolean> {
  try {
    await lstat(folder);

    return true;
  } catch {
    return false;
  }
}

function createStatusAnswer(queue: DotQueue, taskId: string): DotStatusAnswer {
  const task = queue.getTask(taskId);

  if (task == null) {
    return { kind: "missing" };
  }

  const settings = queue.getSettings();

  return {
    kind: "task",
    status: task.status,
    queuePaused: settings.isPaused,
    pauseReason: settings.pauseReason,
    answer: task.progress.answer ?? null,
    error: task.progress.error ?? null,
  };
}

function createListAnswer(queue: DotQueue): DotListAnswer {
  const settings = queue.getSettings();
  const tasks = queue.listTasks().map(function summarizeTask(task) {
    const status: DotTaskStatus = task.status;

    return {
      id: task.id,
      status,
      createdAt: task.times.createdAt,
      promptStart: task.prompt.slice(0, largestPromptStartCharacters),
    };
  });

  return {
    queuePaused: settings.isPaused,
    pauseReason: settings.pauseReason,
    tasks,
  };
}
