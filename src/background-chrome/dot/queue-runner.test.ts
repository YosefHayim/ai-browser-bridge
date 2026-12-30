// Checks the runner against the real queue files, the real done rule and the
// real live status listener. Only the Dot page and the clock are scripted.

import { readdirSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type {
  DotListAnswer,
  DotStatusAnswer,
} from "@/background-chrome/dot/call.ts";
import { DotQueue } from "@/background-chrome/dot/queue.ts";
import { DotQueueRunner } from "@/background-chrome/dot/queue-runner.ts";
import type { DotRunnerTools } from "@/background-chrome/dot/task-runner.ts";
import {
  ScriptedDotWorld,
  testStartTime,
} from "@/chat/dot/scripted-dot-world.ts";

const prompt = "Check whether the invoice was paid.";
const pacingMilliseconds = 180_000;
const minuteMilliseconds = 60_000;

let testFolder = "";
let queueFolder = "";

beforeEach(async () => {
  testFolder = await mkdtemp(join(tmpdir(), "bridge-dot-runner-"));
  queueFolder = join(testFolder, "dot-queue");
});

afterEach(async () => {
  await rm(testFolder, { recursive: true, force: true });
});

function createRunner(
  world: ScriptedDotWorld,
  toolChanges: Partial<DotRunnerTools> = {},
): DotQueueRunner {
  const tools: DotRunnerTools = {
    clock: world.clock,
    timeoutMs: 60 * minuteMilliseconds,
    choosePacingMilliseconds() {
      return pacingMilliseconds;
    },
    async openSession() {
      return world.createSession();
    },
    ...toolChanges,
  };

  return new DotQueueRunner(queueFolder, tools);
}

// Dot says "On it.", works, and finishes. Each call gives one task its work.
function playWork(world: ScriptedDotWorld, answerWords: string): void {
  world.onSend = function playDotWork(page, sentPrompt) {
    page.addOurMessage(sentPrompt);
    page.after(1_000, () => page.addDotMessage("On it."));
    page.after(2_000, () => page.sendInProgress());
    page.keepSocketAlive(3 * minuteMilliseconds);
    page.after(2 * minuteMilliseconds, () => page.addDotMessage(answerWords));
    page.after(2 * minuteMilliseconds + 30_000, () => page.sendCompleted());
  };
}

function createIdleWorld(): ScriptedDotWorld {
  const world = new ScriptedDotWorld();

  world.addDotMessage("Dot posted this on its own.", testStartTime - 3_600_000);
  world.sendCompleted();

  return world;
}

async function getStatus(
  runner: DotQueueRunner,
  task: string,
): Promise<DotStatusAnswer> {
  return (await runner.answerDotCall(
    { name: "status", task },
    {},
  )) as DotStatusAnswer;
}

async function addTask(
  runner: DotQueueRunner,
  taskPrompt = prompt,
): Promise<string> {
  const added = (await runner.answerDotCall(
    { name: "add", prompt: taskPrompt },
    { debugPort: 9333 },
  )) as { task: string };

  return added.task;
}

function readTaskStatuses(): string[] {
  const statuses: string[] = [];

  for (const fileName of readdirSync(queueFolder)) {
    if (fileName == "queue.json") {
      continue;
    }

    if (fileName.endsWith(".json") == false) {
      continue;
    }

    const fields = JSON.parse(
      readFileSync(join(queueFolder, fileName), "utf8"),
    );

    statuses.push(String(fields.status));
  }

  return statuses;
}

describe("DotQueueRunner", () => {
  test("sends a task, waits for Dot to be done, and keeps the whole answer", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world);

    playWork(world, "The invoice was paid.");

    const task = await addTask(runner);

    await runner.waitForIdle();

    const status = await getStatus(runner, task);

    expect(status).toMatchObject({
      kind: "task",
      status: "done",
      queuePaused: false,
    });
    expect(status.kind == "task" && status.answer?.words).toBe(
      "On it.\n\nThe invoice was paid.",
    );
    expect(world.clickTimes).toHaveLength(1);
  });

  test("has saved sending on disk at the moment of the click", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world);
    const statusesAtClick: string[][] = [];

    world.onSend = function noteDiskAtClick(page, sentPrompt) {
      statusesAtClick.push(readTaskStatuses());
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("Yes."));
      page.after(2_000, () => page.sendInProgress());
      page.after(65_000, () => page.sendCompleted());
      page.keepSocketAlive(2 * minuteMilliseconds);
    };

    await addTask(runner);
    await runner.waitForIdle();

    expect(statusesAtClick).toEqual([["sending"]]);
  });

  test("sends each task exactly once when calls arrive together", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world);

    playWork(world, "Answer.");

    const [firstTask, secondTask] = await Promise.all([
      addTask(runner, "first prompt"),
      addTask(runner, "second prompt"),
      getStatus(runner, "0123456789ab"),
      getStatus(runner, "0123456789ab"),
      runner.answerDotCall({ name: "resume" }, {}),
    ]);

    await runner.waitForIdle();

    expect(world.typedPrompts).toEqual(["first prompt", "second prompt"]);
    expect(world.clickTimes).toHaveLength(2);
    expect((await getStatus(runner, firstTask)).kind).toBe("task");
    expect(readTaskStatuses().sort()).toEqual(["done", "done"]);
    expect(secondTask).not.toBe(firstTask);
  });

  test("waits the pause between tasks before sending the next one", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world);

    playWork(world, "Answer.");
    await addTask(runner, "first prompt");
    await addTask(runner, "second prompt");
    await runner.waitForIdle();

    const [firstClick, secondClick] = world.clickTimes;

    expect(secondClick).toBeGreaterThanOrEqual(
      (firstClick ?? 0) + 2 * minuteMilliseconds + pacingMilliseconds,
    );
  });

  test("holds the ChatGPT lane only while it types, never while it waits for Dot", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world);

    playWork(world, "Answer.");
    await addTask(runner);
    await runner.waitForIdle();

    expect(world.laneUseCount).toBe(1);
    expect(world.hasWaitedInLane).toBe(false);
  });

  test("answers a status call at once while a task is being worked on", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world);
    let releaseGate = function startGate() {};
    const gate = new Promise<void>(function holdPauses(resolve) {
      releaseGate = resolve;
    });

    playWork(world, "Answer.");

    // The runner first waits a minute for a quiet Dot. The gate holds its
    // pauses only from the moment the task is sent.
    const playWorkAfterSend = world.onSend;

    world.onSend = function holdPausesAfterSend(page, sentPrompt) {
      playWorkAfterSend(page, sentPrompt);
      world.clock.pauseGate = gate;
    };

    const task = await addTask(runner);

    // Wait until the task is sent and the runner is waiting for Dot.
    while (readTaskStatuses().join() != "working") {
      await new Promise((resolve) => setImmediate(resolve));
    }

    const status = await getStatus(runner, task);
    const list = (await runner.answerDotCall(
      { name: "list" },
      {},
    )) as DotListAnswer;

    expect(status).toMatchObject({ kind: "task", status: "working" });
    expect(list.tasks.map((listed) => listed.status)).toEqual(["working"]);
    expect(runner.isBusy()).toBe(true);

    releaseGate();
    world.clock.pauseGate = null;
    await runner.waitForIdle();

    expect(runner.isBusy()).toBe(false);
  });

  test("pauses the queue when a task fails, and does not send the next one", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world);

    // Dot never shows our message, so the send is not confirmed.
    world.onSend = function sendNothing() {};

    const firstTask = await addTask(runner, "first prompt");
    const secondTask = await addTask(runner, "second prompt");

    await runner.waitForIdle();

    const firstStatus = await getStatus(runner, firstTask);
    const secondStatus = await getStatus(runner, secondTask);

    expect(firstStatus).toMatchObject({
      kind: "task",
      status: "failed",
      queuePaused: true,
    });
    expect(secondStatus).toMatchObject({
      kind: "task",
      status: "queued",
      queuePaused: true,
    });
    expect(world.clickTimes).toHaveLength(1);
    expect(world.typedPrompts).toEqual(["first prompt"]);
  });

  test("goes on with the next task after resume, and never sends the failed one again", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world);

    world.onSend = function sendNothing() {};

    await addTask(runner, "first prompt");

    const secondTask = await addTask(runner, "second prompt");

    await runner.waitForIdle();
    playWork(world, "Second answer.");
    await runner.answerDotCall({ name: "resume" }, {});
    await runner.waitForIdle();

    expect(world.typedPrompts).toEqual(["first prompt", "second prompt"]);
    expect(await getStatus(runner, secondTask)).toMatchObject({
      kind: "task",
      status: "done",
      queuePaused: false,
    });
  });

  test("keeps a failed task's error free of the prompt", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world);

    world.onSend = function sendNothing() {};

    const task = await addTask(runner, "a secret prompt about the invoice");

    await runner.waitForIdle();

    const status = await getStatus(runner, task);

    expect(JSON.stringify(status)).not.toContain("secret prompt");
    expect(JSON.stringify(status)).not.toContain("invoice");
  });

  test("fails a task that Dot does not finish in time, and stops listening to the page", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world, { timeoutMs: 10 * minuteMilliseconds });

    world.onSend = function playSlowWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("On it."));
      page.after(2_000, () => page.sendInProgress());
      page.keepSocketAlive(20 * minuteMilliseconds);
    };

    const task = await addTask(runner);

    await runner.waitForIdle();

    // A frame that comes later has no one to hear it.
    expect(world.activeListeners.size).toBe(0);
    expect(await getStatus(runner, task)).toMatchObject({
      kind: "task",
      status: "failed",
      queuePaused: true,
    });
    expect(readTaskStatuses()).toEqual(["failed"]);
  });

  test("pauses the queue and sends nothing when Dot stays busy with its own work", async () => {
    const world = new ScriptedDotWorld();
    const runner = createRunner(world);

    world.sendInProgress();
    world.keepSocketAlive(20 * minuteMilliseconds);

    const task = await addTask(runner);

    await runner.waitForIdle();

    expect(world.clickTimes).toHaveLength(0);
    expect(await getStatus(runner, task)).toMatchObject({
      kind: "task",
      status: "queued",
      queuePaused: true,
    });
  });

  test("pauses the queue when Dot's page cannot be opened", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world, {
      async openSession() {
        throw new Error("ChatGPT asks for a human check.");
      },
    });
    const task = await addTask(runner);

    await runner.waitForIdle();

    const status = await getStatus(runner, task);

    expect(status).toMatchObject({
      kind: "task",
      status: "queued",
      queuePaused: true,
    });
    expect(status.kind == "task" && status.pauseReason).toContain(
      "human check",
    );
  });

  test("does not send a task that was removed while the runner waited between tasks", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world);

    playWork(world, "Answer.");
    await addTask(runner, "first prompt");

    const secondTask = await addTask(runner, "second prompt");

    // The second task is removed while the first one is still being worked on.
    world.after(minuteMilliseconds, function removeSecondTask() {
      void runner.answerDotCall({ name: "remove", task: secondTask }, {});
    });
    await runner.waitForIdle();

    expect(world.typedPrompts).toEqual(["first prompt"]);
    expect((await getStatus(runner, secondTask)).kind).toBe("missing");
  });

  test("fails a task when the connection drops right after the click, and never sends it again", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world);
    const unreachable = {
      kind: "unreachable",
      reason: "Chrome closed",
    } as const;

    world.onSend = function loseTheConnection(page) {
      page.listAttempts.push(unreachable, unreachable, unreachable);
    };

    const task = await addTask(runner);

    await runner.waitForIdle();

    expect(await getStatus(runner, task)).toMatchObject({
      kind: "task",
      status: "failed",
      queuePaused: true,
    });

    await runner.answerDotCall({ name: "resume" }, {});
    await runner.waitForIdle();

    expect(world.clickTimes).toHaveLength(1);
  });

  test("keeps a working task when the connection drops, and watches it again after resume", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world);
    const unreachable = {
      kind: "unreachable",
      reason: "Chrome closed",
    } as const;
    let hasCompleted = false;

    world.onSend = function playWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("On it."));
      page.after(2_000, () => page.sendInProgress());
      page.keepSocketAlive(5 * minuteMilliseconds);
      page.after(3_000, () => page.addDotMessage("The answer."));
      page.after(30_000, () => {
        hasCompleted = true;
        page.sendCompleted();
      });
    };
    world.beforeListCall = function loseTheConnectionAfterCompleted() {
      if (hasCompleted == false) {
        return;
      }

      if (world.listAttempts.length > 0) {
        return;
      }

      if (world.listCallCount > 40) {
        return;
      }

      world.listAttempts.push(unreachable, unreachable, unreachable);
    };

    const task = await addTask(runner);

    await runner.waitForIdle();

    expect(await getStatus(runner, task)).toMatchObject({
      kind: "task",
      status: "working",
      queuePaused: true,
    });

    world.beforeListCall = null;
    world.listAttempts.length = 0;
    await world.clock.pause(5 * minuteMilliseconds);
    await runner.answerDotCall({ name: "resume" }, {});
    await runner.waitForIdle();

    expect(await getStatus(runner, task)).toMatchObject({
      kind: "task",
      status: "done",
      queuePaused: false,
    });
    expect(world.clickTimes).toHaveLength(1);
  });

  test("lists the tasks, removes a queued one, and clears the finished ones", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world);

    world.onSend = function sendNothing() {};

    const failedTask = await addTask(runner, "first prompt");
    const queuedTask = await addTask(runner, "second prompt");

    await runner.waitForIdle();

    const list = (await runner.answerDotCall(
      { name: "list" },
      {},
    )) as DotListAnswer;

    expect(list.queuePaused).toBe(true);
    expect(list.tasks.map((listed) => [listed.id, listed.status])).toEqual([
      [failedTask, "failed"],
      [queuedTask, "queued"],
    ]);
    expect(list.tasks[0]?.promptStart).toBe("first prompt");
    await expect(runner.answerDotCall({ name: "clear" }, {})).resolves.toEqual({
      cleared: 1,
    });
    await runner.answerDotCall({ name: "remove", task: queuedTask }, {});
    expect((await getStatus(runner, queuedTask)).kind).toBe("missing");
  });
});

describe("DotQueueRunner after a restart", () => {
  async function createWorkingTask(world: ScriptedDotWorld): Promise<string> {
    const queue = await DotQueue.open(queueFolder, world.clock);
    const added = await queue.addTask(prompt, { debugPort: 9333 });
    const ours = world.addOurMessage(
      prompt,
      testStartTime - 10 * minuteMilliseconds,
    );

    world.addDotMessage("On it.", testStartTime - 9 * minuteMilliseconds);
    world.addDotMessage("The answer.", testStartTime - 5 * minuteMilliseconds);
    await queue.markSending(added.task);
    await queue.markWorking(added.task, ours.id);
    await queue.waitForSaves();

    return added.task;
  }

  test("keeps watching a working task and sends nothing new", async () => {
    const world = createIdleWorld();
    const workingTask = await createWorkingTask(world);
    const queue = await DotQueue.open(queueFolder, world.clock);
    const queuedTask = (await queue.addTask("a later prompt", {})).task;
    const runner = createRunner(world);

    playWork(world, "Later answer.");
    await runner.resumeWatching();
    await runner.waitForIdle();

    expect(await getStatus(runner, workingTask)).toMatchObject({
      kind: "task",
      status: "done",
    });
    // The queued task waits: nothing was added, resumed or waited for since the start.
    expect(world.clickTimes).toHaveLength(0);
    expect(readTaskStatuses().sort()).toEqual(["done", "queued"]);

    // A status call is a command that waits, so it lets the queue send again.
    await getStatus(runner, queuedTask);
    await runner.waitForIdle();

    expect(world.typedPrompts).toEqual(["a later prompt"]);
  });

  test("fails a task that was being sent and never sends it again", async () => {
    const world = createIdleWorld();
    const queue = await DotQueue.open(queueFolder, world.clock);
    const task = (await queue.addTask(prompt, {})).task;

    await queue.markSending(task);

    const runner = createRunner(world);

    playWork(world, "Answer.");
    await runner.resumeWatching();
    await runner.answerDotCall({ name: "resume" }, {});
    await runner.waitForIdle();

    expect(await getStatus(runner, task)).toMatchObject({
      kind: "task",
      status: "failed",
    });
    expect(world.clickTimes).toHaveLength(0);
  });

  test("sends nothing after a send cut off by a crash, until resume", async () => {
    const world = createIdleWorld();
    const queue = await DotQueue.open(queueFolder, world.clock);
    const cutOffTask = (await queue.addTask(prompt, {})).task;
    const laterTask = (await queue.addTask("a later prompt", {})).task;

    await queue.markSending(cutOffTask);

    const runner = createRunner(world);

    playWork(world, "Later answer.");
    await runner.resumeWatching();

    // A status call is a command that waits, so only the pause holds it back.
    expect(await getStatus(runner, laterTask)).toMatchObject({
      kind: "task",
      status: "queued",
      queuePaused: true,
    });
    await runner.waitForIdle();

    expect(world.clickTimes).toHaveLength(0);

    await runner.answerDotCall({ name: "resume" }, {});
    await runner.waitForIdle();

    expect(world.typedPrompts).toEqual(["a later prompt"]);
  });

  test("starts nothing and takes no lock when no task was ever queued", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world);

    await runner.resumeWatching();

    expect(runner.isBusy()).toBe(false);
    await expect(rm(queueFolder, { recursive: false })).rejects.toThrow();
  });
});

describe("DotQueueRunner with two background processes", () => {
  test("lets only one runner run the queue, and tells the other the queue is busy", async () => {
    const world = createIdleWorld();
    const firstRunner = createRunner(world);
    const secondRunner = createRunner(world);

    playWork(world, "Answer.");
    await addTask(firstRunner);

    await expect(addTask(secondRunner)).rejects.toThrow(
      "Another background Chrome process is running the Dot queue",
    );
    expect(await getStatus(secondRunner, "0123456789ab")).toEqual({
      kind: "busy",
      reason: `Another background Chrome process is running the Dot queue. Try again in a moment. If no other background process runs, remove this lock file: ${join(queueFolder, "runner.lock")}`,
    });

    await firstRunner.waitForIdle();

    expect(world.clickTimes).toHaveLength(1);
  });

  test("lets the newer runner take over after the older one lets go", async () => {
    const world = createIdleWorld();
    const firstRunner = createRunner(world);
    const secondRunner = createRunner(world);

    await firstRunner.answerDotCall({ name: "list" }, {});
    await firstRunner.retire();

    await expect(
      secondRunner.answerDotCall({ name: "list" }, {}),
    ).resolves.toMatchObject({
      tasks: [],
    });
    // The older runner answers nothing once it let go, so it never writes again.
    await expect(
      firstRunner.answerDotCall({ name: "list" }, {}),
    ).rejects.toThrow("Another background Chrome process");
  });
});

describe("DotQueueRunner retire and failures to open", () => {
  async function isLockFileThere(): Promise<boolean> {
    try {
      await stat(join(queueFolder, "runner.lock"));

      return true;
    } catch {
      return false;
    }
  }

  test("finishes a call that is in flight before it lets go of the lock", async () => {
    const world = createIdleWorld();
    let openedSessionCount = 0;
    const runner = createRunner(world, {
      async openSession() {
        openedSessionCount += 1;

        return world.createSession();
      },
    });

    // The add is still taking the lock when the retire starts.
    const adding = addTask(runner);
    const retiring = runner.retire();

    await expect(adding).resolves.toMatch(/^[0-9a-f]{12}$/);
    await retiring;

    expect(await isLockFileThere()).toBe(false);
    expect(readTaskStatuses()).toEqual(["queued"]);
    // A background process that is leaving sends nothing.
    expect(openedSessionCount).toBe(0);
    expect(runner.isBusy()).toBe(false);
  });

  test("tells a call that comes after the retire started that the queue is busy", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world);

    await runner.answerDotCall({ name: "list" }, {});

    const retiring = runner.retire();

    await expect(addTask(runner)).rejects.toThrow(
      "Another background Chrome process",
    );
    await retiring;
    expect(readTaskStatuses()).toEqual([]);
  });

  test("lets go of the lock when the queue cannot be opened", async () => {
    const world = createIdleWorld();
    const runner = createRunner(world);

    // A leftover save that is a folder cannot be removed, so opening fails.
    await mkdir(join(queueFolder, "task.partial"), { recursive: true });

    await expect(runner.answerDotCall({ name: "list" }, {})).rejects.toThrow();

    expect(await isLockFileThere()).toBe(false);
  });

  test("opens no page for a status call while the queue is paused", async () => {
    const world = createIdleWorld();
    const queue = await DotQueue.open(queueFolder, world.clock);
    const task = (await queue.addTask(prompt, {})).task;

    await queue.markSending(task);
    await queue.markWorking(task, "message-1");
    await queue.pause("Dot task failed earlier.");
    await queue.waitForSaves();

    let openedSessionCount = 0;
    const runner = createRunner(world, {
      async openSession() {
        openedSessionCount += 1;

        return world.createSession();
      },
    });

    expect(await getStatus(runner, task)).toMatchObject({
      kind: "task",
      status: "working",
      queuePaused: true,
    });
    await runner.waitForIdle();

    expect(openedSessionCount).toBe(0);
  });
});
