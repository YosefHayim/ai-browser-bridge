// What the queue tells a command that asks about it.

import type {
  DotListAnswer,
  DotStatusAnswer,
} from "@/background-chrome/dot/call.ts";
import type { DotQueue } from "@/background-chrome/dot/queue.ts";
import { getDotRunnerLockPath } from "@/background-chrome/dot/runner-lock.ts";
import type { DotTaskStatus } from "@/background-chrome/dot/task.ts";

const largestPromptStartCharacters = 80;

export function createQueueBusyReason(folder: string): string {
  const lockPath = getDotRunnerLockPath(folder);

  return `Another background Chrome process is running the Dot queue. Try again in a moment. If no other background process runs, remove this lock file: ${lockPath}`;
}

export function createStatusAnswer(
  queue: DotQueue,
  taskId: string,
): DotStatusAnswer {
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

export function createListAnswer(queue: DotQueue): DotListAnswer {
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
