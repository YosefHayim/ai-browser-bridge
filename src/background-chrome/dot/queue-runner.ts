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
import {
  createListAnswer,
  createQueueBusyReason,
  createStatusAnswer,
} from "@/background-chrome/dot/answers.ts";
import type {
  AddedDotTaskAnswer,
  DotQueueAction,
  DotStatusAnswer,
} from "@/background-chrome/dot/call.ts";
import { DotQueue } from "@/background-chrome/dot/queue.ts";
import { prepareDotQueueFolder } from "@/background-chrome/dot/queue-folder.ts";
import {
  type DotRunnerLock,
  takeDotRunnerLock,
} from "@/background-chrome/dot/runner-lock.ts";
import {
  type DotRunnerTools,
  DotTaskRunner,
} from "@/background-chrome/dot/task-runner.ts";
import { describeTaskError } from "@/chat/dot/turn-end.ts";

const shortestPacingMilliseconds = 3 * 60_000;
const longestPacingMilliseconds = 10 * 60_000;

export function getDotQueueFolder(): string {
  return join(homedir(), ".ai-browser-bridge", "dot-queue");
}

export function chooseDotPacingMilliseconds(): number {
  return randomInt(shortestPacingMilliseconds, longestPacingMilliseconds + 1);
}

export class DotQueueRunner {
  private readonly folder: string;
  private readonly tools: DotRunnerTools;
  private readonly taskRunner: DotTaskRunner;
  private queue: DotQueue | null = null;
  private lock: DotRunnerLock | null = null;
  private openingQueue: Promise<DotQueue | null> | null = null;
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
    this.taskRunner = new DotTaskRunner(tools);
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
      await this.taskRunner.finishWorkingTask(queue);
      await this.sendQueuedTasks(queue);
    } catch (error: unknown) {
      // The task keeps the status it has. A working task is watched again after
      // resume, and a queued task is sent then.
      await this.pauseAfterFailure(queue, describeTaskError(error));
    } finally {
      await this.taskRunner.closeSession();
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

      const canGoOn = await this.taskRunner.sendQueuedTask(queue, task);

      if (canGoOn == false) {
        return;
      }
    }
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
