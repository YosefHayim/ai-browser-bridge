// Checks what ask --dot says when something goes wrong after the prompt is
// already in the queue. The background Chrome process and the clock are
// scripted.

import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { DotStatusAnswer } from "@/background-chrome/dot/call.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import { runDotAsk } from "./ask.ts";

const taskId = "9c1b0a2d3e4f";

const background = vi.hoisted(function createScriptedBackground() {
  return {
    now: 0,
    readStatus: async function readNothing(): Promise<unknown> {
      return null;
    },
  };
});

vi.mock("@/background-chrome/send-call.ts", function scriptDotCalls() {
  return {
    async callDotQueue(_address: unknown, action: { name: string }) {
      if (action.name == "add") {
        return { task: "9c1b0a2d3e4f", position: 1 };
      }

      return await background.readStatus();
    },
  };
});

vi.mock("@/common/wait-clock.ts", function stepTheClock() {
  return {
    realReplyClock: {
      now() {
        return background.now;
      },
      // A pause with a stop signal is the deadline, which these reads beat.
      async pause(milliseconds: number, stopSignal?: AbortSignal) {
        if (stopSignal != null) {
          await new Promise(function neverEnd() {});
        }

        background.now += milliseconds;
      },
    },
  };
});

vi.mock("@/cli/background-wait.ts", function failToStartTheWait() {
  return {
    async startBackgroundWait() {
      throw new Error("spawn failed");
    },
  };
});

beforeEach(function quietTheTerminal() {
  vi.spyOn(console, "log").mockImplementation(function ignore() {});
  vi.spyOn(console, "error").mockImplementation(function ignore() {});
});

function createAskFlags(overrides: Partial<CliOptionValues>): CliOptionValues {
  return {
    asJson: false,
    startNew: false,
    dot: true,
    ...overrides,
  };
}

function answerWithTask(
  changes: Partial<DotStatusAnswer & { kind: "task" }>,
): void {
  background.readStatus = async function readTask() {
    return {
      kind: "task",
      status: "queued",
      queuePaused: false,
      pauseReason: null,
      error: null,
      answer: null,
      ...changes,
    };
  };
}

async function askDot(
  overrides: Partial<CliOptionValues> = {},
): Promise<string> {
  try {
    await runDotAsk(createAskFlags(overrides), "Send Dana the report");
  } catch (error: unknown) {
    return String(error);
  }

  return "";
}

describe("ask --dot after the prompt is queued", () => {
  test("names the waiting task and says to resume when the queue is paused", async () => {
    answerWithTask({
      queuePaused: true,
      pauseReason: "Dot task 3f2a failed.",
    });

    expect(await askDot()).toBe(
      `Error: The Dot queue is paused: Dot task 3f2a failed.\nYour prompt waits as Dot task ${taskId}. Do not send it again. Run bridge dot resume.`,
    );
  });

  test("names the task, without saying it waits, when the connection is lost", async () => {
    background.readStatus = async function loseTheConnection() {
      throw new Error("connect ECONNREFUSED");
    };

    expect(await askDot()).toBe(
      `Error: connect ECONNREFUSED\nYour prompt is Dot task ${taskId}, which may have been sent. Do not send it again. Run bridge dot wait ${taskId}.`,
    );
  });

  test("says a task Dot works on may have been sent when the time runs out", async () => {
    answerWithTask({ status: "working" });

    expect(await askDot({ timeout: "1" })).toBe(
      `Error: Dot did not finish in time.\nYour prompt is Dot task ${taskId}, which may have been sent. Do not send it again. Run bridge dot wait ${taskId}.`,
    );
  });

  test("does not say a task being sent waits while the pause is saved", async () => {
    answerWithTask({
      status: "sending",
      queuePaused: true,
      pauseReason: "Dot task 9c1b failed.",
    });

    expect(await askDot()).toBe(
      `Error: The Dot queue is paused: Dot task 9c1b failed.\nYour prompt is Dot task ${taskId}, which may have been sent. Do not send it again. Run bridge dot resume.`,
    );
  });

  test("says its own task failed, not that it still waits", async () => {
    answerWithTask({
      status: "failed",
      queuePaused: true,
      error: "Dot did not answer.",
    });

    expect(await askDot()).toBe(
      `Error: Dot did not answer.\nYour prompt was Dot task ${taskId}, which failed. Do not send it again. Run bridge dot resume.`,
    );
  });

  test("names the finished task when the answer cannot be saved", async () => {
    answerWithTask({
      status: "done",
      answer: {
        words: "Sent.",
        choices: [],
        messageIds: ["m1"],
        wasCut: false,
        pageUrl: "https://chatgpt.com/dots/x",
      },
    });

    // The path is a folder, so the answer cannot be written over it.
    const testFolder = await mkdtemp(join(tmpdir(), "bridge-dot-ask-"));
    const answerFolder = join(testFolder, "answer.md");

    await mkdir(answerFolder);

    const shownError = await askDot({ out: answerFolder });

    await rm(testFolder, { recursive: true, force: true });

    expect(shownError).toContain(
      `\nYour prompt was Dot task ${taskId}, which is done. Do not send it again. Run bridge dot wait ${taskId}.`,
    );
  });

  test("says a removed task may have been sent, and to look in Dot first", async () => {
    background.readStatus = async function findNoTask() {
      return { kind: "missing" };
    };

    expect(await askDot()).toContain(
      `\nYour prompt was Dot task ${taskId}, which may already have been sent. Do not send it again before you look in Dot itself.`,
    );
  });

  test("says not to send it again when the detached wait does not start", async () => {
    expect(await askDot({ detach: true, onDone: "notify" })).toBe(
      `Error: The background wait did not start (spawn failed).\nYour prompt is Dot task ${taskId}, which may have been sent. Do not send it again. Run bridge dot wait ${taskId}.`,
    );
  });
});
