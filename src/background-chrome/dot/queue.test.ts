import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { parseDotTaskFile } from "@/background-chrome/dot/parse-task-file.ts";
import {
  DotQueue,
  largestWaitingTaskCount,
} from "@/background-chrome/dot/queue.ts";
import { largestPromptCharacters } from "@/background-chrome/dot/task.ts";
import type { DotAnswer } from "@/chat/dot/answer.ts";

let testFolder = "";
let queueFolder = "";
let currentTime = 1_000_000;
const clock = {
  now() {
    currentTime += 1_000;

    return currentTime;
  },
};
const answer: DotAnswer = {
  words: "The answer.",
  choices: ["Thanks"],
  messageIds: ["m1"],
  wasCut: false,
  pageUrl: "https://chatgpt.com/dots/x",
};

// How many saves still reach the disk before the process "crashes".
const disk = vi.hoisted(function allowEverySave() {
  return { savesLeft: Number.POSITIVE_INFINITY };
});

vi.mock("@/common/private-file.ts", async function crashWhenAsked(loadReal) {
  const real = await loadReal<typeof import("@/common/private-file.ts")>();

  return {
    async writePrivateFile(filePath: string, fileWords: string) {
      if (disk.savesLeft == 0) {
        throw new Error("The process stopped.");
      }

      disk.savesLeft -= 1;
      await real.writePrivateFile(filePath, fileWords);
    },
  };
});

beforeEach(async () => {
  testFolder = await mkdtemp(join(tmpdir(), "bridge-dot-queue-"));
  queueFolder = join(testFolder, "dot-queue");
  currentTime = 1_000_000;
  disk.savesLeft = Number.POSITIVE_INFINITY;
});

afterEach(async () => {
  await rm(testFolder, { recursive: true, force: true });
});

async function openQueue(): Promise<DotQueue> {
  return await DotQueue.open(queueFolder, clock);
}

async function readTaskFile(taskId: string): Promise<Record<string, unknown>> {
  const fileWords = await readFile(join(queueFolder, `${taskId}.json`), "utf8");

  return JSON.parse(fileWords);
}

describe("DotQueue.addTask", () => {
  test("queues tasks in order and says each one's place in line", async () => {
    const queue = await openQueue();
    const first = await queue.addTask("first prompt", {});
    const second = await queue.addTask("second prompt", {});

    expect(first.position).toBe(1);
    expect(second.position).toBe(2);
    expect(first.task).toMatch(/^[0-9a-f]{12}$/);
    expect(queue.findNextQueuedTask()?.id).toBe(first.task);
    expect(queue.listTasks().map((task) => task.id)).toEqual([
      first.task,
      second.task,
    ]);
  });

  test("saves each task in a file only its owner can read", async () => {
    const queue = await openQueue();
    const added = await queue.addTask("a prompt", { debugPort: 9333 });
    const isWindows = process.platform == "win32";

    expect((await readTaskFile(added.task))["status"]).toBe("queued");

    if (isWindows == false) {
      expect(
        (await stat(join(queueFolder, `${added.task}.json`))).mode & 0o777,
      ).toBe(0o600);
      expect((await stat(queueFolder)).mode & 0o777).toBe(0o700);
    }
  });

  test("leaves no half-written file behind", async () => {
    const queue = await openQueue();

    await queue.addTask("a prompt", {});
    await queue.waitForSaves();

    const fileNames = await readdir(queueFolder);

    expect(
      fileNames.filter((fileName) => fileName.endsWith(".partial")),
    ).toEqual([]);
  });

  test("refuses an empty prompt and a prompt above the limit", async () => {
    const queue = await openQueue();

    await expect(queue.addTask("   ", {})).rejects.toThrow("needs a prompt");
    await expect(
      queue.addTask("x".repeat(largestPromptCharacters + 1), {}),
    ).rejects.toThrow("at most 20000 characters");
    await expect(
      queue.addTask("x".repeat(largestPromptCharacters), {}),
    ).resolves.toBeDefined();
  });

  test("refuses a task when 50 are already waiting, and counts only waiting ones", async () => {
    // The 50 files are made directly. Saving 50 tasks one by one flushes each
    // to disk and takes seconds, and the save is tested elsewhere.
    await mkdir(queueFolder, { recursive: true });

    const addedTasks: string[] = [];

    for (let count = 0; count < largestWaitingTaskCount; count += 1) {
      const taskId = count.toString(16).padStart(12, "0");

      addedTasks.push(taskId);
      await writeFile(
        join(queueFolder, `${taskId}.json`),
        JSON.stringify({
          id: taskId,
          prompt: `prompt ${count}`,
          status: "queued",
          times: { createdAt: 1_000 + count },
          progress: {},
        }),
      );
    }

    const queue = await openQueue();

    expect(queue.countWaitingTasks()).toBe(largestWaitingTaskCount);

    await expect(queue.addTask("one more", {})).rejects.toThrow(
      "already has 50 waiting tasks",
    );

    const firstTask = addedTasks[0] ?? "";

    await queue.markSending(firstTask);
    await queue.markWorking(firstTask, "m1");
    await queue.markDone(firstTask, answer);

    await expect(queue.addTask("fits now", {})).resolves.toBeDefined();
  });
});

describe("DotQueue transitions", () => {
  test("goes from queued to sending to working to done, and keeps the answer", async () => {
    const queue = await openQueue();
    const { task } = await queue.addTask("prompt", {});

    await queue.markSending(task);

    expect(queue.getTask(task)?.status).toBe("sending");

    await queue.markWorking(task, "our-message");
    await queue.markDone(task, answer);
    await queue.waitForSaves();

    const savedTask = await readTaskFile(task);

    expect(savedTask["status"]).toBe("done");
    expect(JSON.stringify(savedTask)).toContain("The answer.");
    expect(queue.getTask(task)?.progress.ourMessageId).toBe("our-message");
  });

  test("has saved sending on disk when markSending returns", async () => {
    const queue = await openQueue();
    const { task } = await queue.addTask("prompt", {});

    await queue.markSending(task);

    expect((await readTaskFile(task))["status"]).toBe("sending");
  });

  test("never lets a task that failed turn done, as a late completed status would", async () => {
    const queue = await openQueue();
    const { task } = await queue.addTask("prompt", {});

    await queue.markSending(task);
    await queue.markFailed(task, "timed out");

    await expect(queue.markDone(task, answer)).rejects.toThrow(
      "is failed, so it cannot change",
    );
    expect(queue.getTask(task)?.status).toBe("failed");
  });

  test("only sends a task once", async () => {
    const queue = await openQueue();
    const { task } = await queue.addTask("prompt", {});

    await queue.markSending(task);

    await expect(queue.markSending(task)).rejects.toThrow(
      "is sending, so it cannot change",
    );
  });

  test("removes only a task that was never sent", async () => {
    const queue = await openQueue();
    const queuedTask = (await queue.addTask("queued", {})).task;
    const sentTask = (await queue.addTask("sent", {})).task;

    await queue.markSending(sentTask);
    await queue.removeTask(queuedTask);

    await expect(queue.removeTask(sentTask)).rejects.toThrow("cannot change");
    await expect(queue.removeTask("0123456789ab")).rejects.toThrow(
      "no Dot task",
    );
    expect(queue.getTask(queuedTask)).toBeUndefined();
    expect((await readdir(queueFolder)).includes(`${queuedTask}.json`)).toBe(
      false,
    );
  });

  test("clears the tasks that ended and keeps the ones that wait", async () => {
    const queue = await openQueue();
    const doneTask = (await queue.addTask("done", {})).task;
    const failedTask = (await queue.addTask("failed", {})).task;
    const queuedTask = (await queue.addTask("queued", {})).task;

    await queue.markSending(doneTask);
    await queue.markDone(doneTask, answer);
    await queue.markFailed(failedTask, "no");

    await expect(queue.clearEndedTasks()).resolves.toBe(2);
    expect(queue.listTasks().map((task) => task.id)).toEqual([queuedTask]);
    expect(
      (await readdir(queueFolder))
        .filter((name) => name.endsWith(".json"))
        .sort(),
    ).toEqual([`${queuedTask}.json`]);
  });

  test("cuts a long error and keeps it short", async () => {
    const queue = await openQueue();
    const { task } = await queue.addTask("prompt", {});

    await queue.markFailed(task, "e".repeat(5_000));

    expect(queue.getTask(task)?.progress.error).toHaveLength(500);
  });
});

describe("DotQueue after a send cut off by a crash", () => {
  test("marks the task failed and pauses the queue until resume", async () => {
    const queue = await openQueue();
    const { task } = await queue.addTask("prompt", {});

    await queue.markSending(task);

    const reopened = await openQueue();

    expect(reopened.getTask(task)?.status).toBe("failed");
    expect(reopened.getSettings().isPaused).toBe(true);
    expect(reopened.getSettings().pauseReason).toContain(
      `Dot task ${task} failed`,
    );
    expect((await openQueue()).getSettings().isPaused).toBe(true);
  });

  test("stays paused when the process crashes again between the two saves", async () => {
    const queue = await openQueue();
    const { task } = await queue.addTask("prompt", {});

    await queue.markSending(task);
    disk.savesLeft = 1;
    await expect(openQueue()).rejects.toThrow("The process stopped.");
    disk.savesLeft = Number.POSITIVE_INFINITY;

    const reopened = await openQueue();

    expect(reopened.getTask(task)?.status).toBe("failed");
    expect(reopened.getSettings().isPaused).toBe(true);
  });
});

describe("DotQueue pause", () => {
  test("pauses and resumes, and keeps the pause after a restart", async () => {
    const queue = await openQueue();

    await queue.pause("Dot task a failed.");
    await queue.setNextSendAt(5_000_000);
    await queue.waitForSaves();

    const reopened = await openQueue();

    expect(reopened.getSettings()).toMatchObject({
      isPaused: true,
      pauseReason: "Dot task a failed.",
      nextSendAt: 5_000_000,
    });

    await reopened.resume();

    expect((await openQueue()).getSettings().isPaused).toBe(false);
  });

  test("keeps the Chrome address the tasks were added for", async () => {
    const queue = await openQueue();

    await queue.addTask("prompt", { cdpUrl: "http://127.0.0.1:9333" });

    expect((await openQueue()).getSettings().address).toEqual({
      cdpUrl: "http://127.0.0.1:9333",
    });
  });

  test("refuses a saved address that is not on this computer", async () => {
    const queue = await openQueue();

    await queue.pause("x");
    await queue.waitForSaves();
    await writeFile(
      join(queueFolder, "queue.json"),
      JSON.stringify({
        isPaused: false,
        pauseReason: null,
        nextSendAt: null,
        address: { cdpUrl: "http://example.com:9333" },
      }),
    );

    const reopenedSettings = (await openQueue()).getSettings();

    expect(reopenedSettings.address).toEqual({});
    expect(reopenedSettings.isPaused).toBe(true);
    expect(reopenedSettings.pauseReason).toContain(
      "queue settings file unreadable",
    );
  });

  test("opens paused, with no pacing, when the settings file is cut short", async () => {
    const queue = await openQueue();

    await queue.pause("x");
    await queue.setNextSendAt(9_999_999);
    await queue.waitForSaves();
    await writeFile(join(queueFolder, "queue.json"), '{"isPaused":fal');

    const reopenedSettings = (await openQueue()).getSettings();

    expect(reopenedSettings.isPaused).toBe(true);
    expect(reopenedSettings.pauseReason).toContain(
      "queue settings file unreadable",
    );
    expect(reopenedSettings.nextSendAt).toBeNull();
  });

  test("opens unpaused when no settings file was ever saved", async () => {
    const settings = (await openQueue()).getSettings();

    expect(settings.isPaused).toBe(false);
    expect(settings.pauseReason).toBeNull();
  });
});

describe("DotQueue.open after a restart", () => {
  test("fails a task that was being sent, and never sends it again", async () => {
    const queue = await openQueue();
    const { task } = await queue.addTask("prompt", {});

    await queue.markSending(task);

    const reopened = await openQueue();
    const restartedTask = reopened.getTask(task);

    expect(restartedTask?.status).toBe("failed");
    expect(restartedTask?.progress.error).toContain(
      "may or may not have reached Dot",
    );
    expect(reopened.findNextQueuedTask()).toBeUndefined();
    expect((await readTaskFile(task))["status"]).toBe("failed");
  });

  test("keeps a working task and a queued task", async () => {
    const queue = await openQueue();
    const workingTask = (await queue.addTask("working", {})).task;
    const queuedTask = (await queue.addTask("queued", {})).task;

    await queue.markSending(workingTask);
    await queue.markWorking(workingTask, "our-message");

    const reopened = await openQueue();

    expect(reopened.findWorkingTask()?.id).toBe(workingTask);
    expect(reopened.findWorkingTask()?.progress.ourMessageId).toBe(
      "our-message",
    );
    expect(reopened.findNextQueuedTask()?.id).toBe(queuedTask);
  });

  test("skips files it cannot trust and still loads the others", async () => {
    const queue = await openQueue();
    const goodTask = (await queue.addTask("good prompt", {})).task;

    await queue.waitForSaves();

    const goodFile = await readFile(
      join(queueFolder, `${goodTask}.json`),
      "utf8",
    );
    const brokenFields = JSON.parse(goodFile);

    // A truncated file, a file with another task's id, a bad status, a task
    // that is too long, and files that are not task files.
    await writeFile(
      join(queueFolder, "aaaaaaaaaaaa.json"),
      goodFile.slice(0, 20),
    );
    await writeFile(join(queueFolder, "bbbbbbbbbbbb.json"), goodFile);
    await writeFile(
      join(queueFolder, "cccccccccccc.json"),
      JSON.stringify({
        ...brokenFields,
        id: "cccccccccccc",
        status: "exploded",
      }),
    );
    await writeFile(
      join(queueFolder, "dddddddddddd.json"),
      JSON.stringify({
        ...brokenFields,
        id: "dddddddddddd",
        prompt: "x".repeat(largestPromptCharacters + 1),
      }),
    );
    await writeFile(join(queueFolder, "..hidden.json"), goodFile);
    await writeFile(join(queueFolder, "notes.txt"), "hello");
    await writeFile(join(queueFolder, `${goodTask}.json.1234.partial`), "half");
    await writeFile(join(queueFolder, "eeeeeeeeeeee.json.tmp"), "half");

    const reopened = await openQueue();

    expect(reopened.listTasks().map((task) => task.id)).toEqual([goodTask]);
    // A file that cannot be read is never taken for a queued task.
    expect(reopened.findNextQueuedTask()?.id).toBe(goodTask);
    expect(
      (await readdir(queueFolder)).some((name) => name.endsWith(".partial")),
    ).toBe(false);
    expect(
      (await readdir(queueFolder)).some((name) => name.endsWith(".tmp")),
    ).toBe(false);
  });

  test("never reads a file that is a link", async () => {
    const queue = await openQueue();
    const goodTask = (await queue.addTask("good prompt", {})).task;

    await queue.waitForSaves();

    const outsideFile = join(testFolder, "outside.json");

    await writeFile(
      outsideFile,
      await readFile(join(queueFolder, `${goodTask}.json`), "utf8"),
    );
    await writeFile(
      outsideFile,
      JSON.stringify({ ...(await readTaskFile(goodTask)), id: "ffffffffffff" }),
    );
    await symlink(outsideFile, join(queueFolder, "ffffffffffff.json"));

    const reopened = await openQueue();

    expect(reopened.getTask("ffffffffffff")).toBeUndefined();
  });

  test("refuses a folder that is a link", async () => {
    const realFolder = join(testFolder, "elsewhere");

    await mkdir(realFolder);
    await symlink(realFolder, queueFolder);

    await expect(openQueue()).rejects.toThrow("not a real folder");
  });

  test("closes the folder to other users even when it was open before", async () => {
    await mkdir(queueFolder, { mode: 0o755 });
    await chmod(queueFolder, 0o755);
    await openQueue();

    if (process.platform != "win32") {
      expect((await stat(queueFolder)).mode & 0o777).toBe(0o700);
    }
  });
});

describe("parseDotTaskFile", () => {
  const goodFields = {
    id: "0123456789ab",
    prompt: "a prompt",
    status: "queued",
    times: { createdAt: 5 },
    progress: {},
  };

  test("reads a good task", () => {
    expect(
      parseDotTaskFile(JSON.stringify(goodFields), "0123456789ab"),
    ).toEqual(goodFields);
  });

  test.each([
    ["an id that is not the file name", { ...goodFields, id: "ba9876543210" }],
    ["a missing prompt", { ...goodFields, prompt: undefined }],
    [
      "a time that is not a number",
      { ...goodFields, times: { createdAt: "now" } },
    ],
    [
      "an answer with the wrong shape",
      { ...goodFields, progress: { answer: { words: 1 } } },
    ],
  ])("refuses a file with %s", (_caseName, badFields) => {
    expect(
      parseDotTaskFile(JSON.stringify(badFields), "0123456789ab"),
    ).toBeNull();
  });

  test.each(["../etc/passwd", "ABCDEF123456", "0123456789a", "0123456789abc"])(
    "refuses the file id %s",
    (fileTaskId) => {
      expect(
        parseDotTaskFile(
          JSON.stringify({ ...goodFields, id: fileTaskId }),
          fileTaskId,
        ),
      ).toBeNull();
    },
  );

  test("never follows a __proto__ field", () => {
    const polluted = `{"id":"0123456789ab","prompt":"p","status":"queued","times":{"createdAt":1},"progress":{},"__proto__":{"status":"done"}}`;

    expect(parseDotTaskFile(polluted, "0123456789ab")?.status).toBe("queued");
  });
});
