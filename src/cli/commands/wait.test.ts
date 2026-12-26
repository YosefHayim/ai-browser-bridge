// Checks how bridge wait paces its reads of the saved reply and when it stops.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { ReplyClock } from "@/common/wait-clock.ts";
import type { ReplyStatus } from "@/providers/chatgpt/reply-status.ts";
import {
  type ReplyStatusReader,
  reportWaitEnding,
  waitForReply,
} from "./wait.ts";

// Time moves only when the wait pauses between reads. The pause that races a
// read against the deadline never ends, so every read wins that race.
class SteppedClock implements ReplyClock {
  currentTime = 0;
  readonly pauses: number[] = [];

  now(): number {
    return this.currentTime;
  }

  async pause(milliseconds: number, stopSignal?: AbortSignal): Promise<void> {
    if (stopSignal != null) {
      return new Promise<void>(function neverEnd() {});
    }

    this.pauses.push(milliseconds);
    this.currentTime += milliseconds;
  }
}

// Gives each read the next status, and the last one again once the list ends.
function createStatusReader(
  statuses: readonly ReplyStatus[],
): ReplyStatusReader {
  let readCount = 0;

  return async function readNextStatus() {
    const nextStatus = statuses[Math.min(readCount, statuses.length - 1)];

    readCount += 1;

    if (nextStatus == null) {
      throw new Error("No scripted reply status.");
    }

    return nextStatus;
  };
}

const pending: ReplyStatus = { kind: "pending", canSeeFailure: true };
const busy: ReplyStatus = { kind: "busy", reason: "HTTP 429" };
const missing: ReplyStatus = { kind: "missing" };
const done: ReplyStatus = { kind: "done", answer: "All set." };
const chatId = "6a1f0c3e-1b2c-4d5e-8f90-123456789abc";

describe("waitForReply", () => {
  test("returns the answer of a reply that is already done", async () => {
    const clock = new SteppedClock();

    await expect(
      waitForReply(createStatusReader([done]), 60_000, clock),
    ).resolves.toEqual({ kind: "done", answer: "All set." });
    expect(clock.pauses).toEqual([]);
  });

  test("reads again every 10 seconds while the reply is on its way", async () => {
    const clock = new SteppedClock();

    await expect(
      waitForReply(createStatusReader([pending, pending, done]), 60_000, clock),
    ).resolves.toEqual({ kind: "done", answer: "All set." });
    expect(clock.pauses).toEqual([10_000, 10_000]);
  });

  test("returns the page message of a failed reply", async () => {
    const failed: ReplyStatus = {
      kind: "failed",
      error: "ChatGPT failed to reply: Something went wrong.",
    };

    await expect(
      waitForReply(
        createStatusReader([pending, failed]),
        60_000,
        new SteppedClock(),
      ),
    ).resolves.toEqual(failed);
  });

  test("times out at the deadline and says whether a failure could be seen", async () => {
    const clock = new SteppedClock();
    const unseenReply: ReplyStatus = { kind: "pending", canSeeFailure: false };

    await expect(
      waitForReply(createStatusReader([unseenReply]), 25_000, clock),
    ).resolves.toEqual({ kind: "timeout", canSeeFailure: false });
    // The last pause is cut to the time left, so the wait ends on time.
    expect(clock.pauses).toEqual([10_000, 10_000, 5_000]);
  });

  test("doubles the pause while ChatGPT is busy, up to one minute", async () => {
    const clock = new SteppedClock();

    await waitForReply(
      createStatusReader([busy, busy, busy, busy, busy, busy, done]),
      600_000,
      clock,
    );

    expect(clock.pauses).toEqual([
      5_000, 10_000, 20_000, 40_000, 60_000, 60_000,
    ]);
  });

  test("starts the busy pause over once the reply is seen again", async () => {
    const clock = new SteppedClock();

    await waitForReply(
      createStatusReader([busy, busy, pending, busy, done]),
      600_000,
      clock,
    );

    expect(clock.pauses).toEqual([5_000, 10_000, 10_000, 5_000]);
  });

  test("gives up on a conversation ChatGPT has not saved for a minute", async () => {
    const clock = new SteppedClock();

    await expect(
      waitForReply(createStatusReader([missing]), 600_000, clock),
    ).rejects.toThrow(
      "ChatGPT has no saved conversation with this id, or it has no prompt yet.",
    );
    expect(clock.currentTime).toBe(60_000);
  });

  test("starts the missing minute over once the conversation is seen", async () => {
    const statuses: ReplyStatus[] = [
      ...Array<ReplyStatus>(6).fill(missing),
      pending,
      ...Array<ReplyStatus>(6).fill(missing),
      done,
    ];

    await expect(
      waitForReply(createStatusReader(statuses), 600_000, new SteppedClock()),
    ).resolves.toEqual({ kind: "done", answer: "All set." });
  });

  test("stops with a clear message when ChatGPT is signed out or refuses", async () => {
    await expect(
      waitForReply(
        createStatusReader([{ kind: "signed-out" }]),
        60_000,
        new SteppedClock(),
      ),
    ).rejects.toThrow("ChatGPT is signed out in Chrome.");
    await expect(
      waitForReply(
        createStatusReader([{ kind: "refused", httpStatus: 400 }]),
        60_000,
        new SteppedClock(),
      ),
    ).rejects.toThrow("ChatGPT refused to show the conversation (HTTP 400).");
    await expect(
      waitForReply(
        createStatusReader([{ kind: "session-refused", httpStatus: 403 }]),
        60_000,
        new SteppedClock(),
      ),
    ).rejects.toThrow("ChatGPT's sign-in check answered HTTP 403.");
  });

  test("times out when one read hangs past the deadline, and stops that read", async () => {
    const readSignals: AbortSignal[] = [];
    const deadlineClock: ReplyClock = {
      now() {
        return 0;
      },
      async pause() {},
    };

    const waitEnding = await waitForReply(
      function hangRead(stopSignal) {
        readSignals.push(stopSignal);

        return new Promise<ReplyStatus>(function neverEnd() {});
      },
      60_000,
      deadlineClock,
    );

    expect(waitEnding).toEqual({ kind: "timeout", canSeeFailure: false });
    expect(readSignals).toHaveLength(1);
    expect(readSignals[0]?.aborted).toBe(true);
  });
});

describe("waitForReply when reads fail", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Fails the first failureCount reads, then gives a done reply.
  function createFailingReader(failureCount: number): ReplyStatusReader {
    let readCount = 0;

    return async function readAfterFailures() {
      readCount += 1;

      if (readCount <= failureCount) {
        throw new Error(
          `Background Chrome process closed before a reply (${readCount}).`,
        );
      }

      return done;
    };
  }

  test("tries a failed read again with the busy pause", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const clock = new SteppedClock();

    await expect(
      waitForReply(createFailingReader(4), 600_000, clock),
    ).resolves.toEqual({ kind: "done", answer: "All set." });
    expect(clock.pauses).toEqual([5_000, 10_000, 20_000, 40_000]);
  });

  test("ends with the last error after five failed reads in a row", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      waitForReply(createFailingReader(5), 600_000, new SteppedClock()),
    ).rejects.toThrow("Background Chrome process closed before a reply (5).");
  });

  test("counts only failed reads in a row", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // Four failures, one busy read, four more failures, then the answer.
    const readSteps = ["fail", "fail", "fail", "fail", "busy"];
    let readCount = 0;

    function readWithBreak(): Promise<ReplyStatus> {
      const readStep = readSteps[readCount % readSteps.length];
      const isAfterSecondRun = readCount >= readSteps.length * 2 - 1;

      readCount += 1;

      if (isAfterSecondRun) {
        return Promise.resolve(done);
      }

      if (readStep == "busy") {
        return Promise.resolve(busy);
      }

      return Promise.reject(
        new Error("Background Chrome process closed before a reply."),
      );
    }

    await expect(
      waitForReply(readWithBreak, 3_600_000, new SteppedClock()),
    ).resolves.toEqual({ kind: "done", answer: "All set." });
    expect(readCount).toBe(10);
  });

  test("says no failure could be seen when no read found the chat", async () => {
    await expect(
      waitForReply(createStatusReader([busy]), 30_000, new SteppedClock()),
    ).resolves.toEqual({ kind: "timeout", canSeeFailure: false });
  });
});

describe("reportWaitEnding", () => {
  let testFolder: string | undefined;

  afterEach(async () => {
    vi.restoreAllMocks();
    process.exitCode = undefined;

    if (testFolder != null) {
      await rm(testFolder, { recursive: true, force: true });
    }
  });

  test("still prints a done answer when --out cannot save it", async () => {
    testFolder = await mkdtemp(join(tmpdir(), "bridge-wait-"));
    const printed = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnings = vi.spyOn(console, "error").mockImplementation(() => {});
    const unsavablePath = join(testFolder, "gone", "answer.md");

    const finishedReply = await reportWaitEnding(
      chatId,
      { kind: "done", answer: "All set." },
      unsavablePath,
      false,
    );

    expect(finishedReply).toEqual({
      conversation: chatId,
      status: "done",
      answer: "All set.",
    });
    expect(printed).toHaveBeenCalledWith("All set.");
    expect(String(warnings.mock.calls[0]?.[0])).toContain(
      `Could not save the answer to ${unsavablePath}`,
    );
    expect(process.exitCode).toBeUndefined();
  });

  test("notes a done reply with no text", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const warnings = vi.spyOn(console, "error").mockImplementation(() => {});

    await reportWaitEnding(
      chatId,
      { kind: "done", answer: " " },
      undefined,
      false,
    );

    expect(warnings).toHaveBeenCalledWith("The reply had no text.");
  });

  test("puts canSeeFailure in the timeout JSON and exits 124", async () => {
    const printed = vi.spyOn(console, "log").mockImplementation(() => {});

    await reportWaitEnding(
      chatId,
      { kind: "timeout", canSeeFailure: false },
      undefined,
      true,
    );

    expect(JSON.parse(String(printed.mock.calls[0]?.[0]))).toMatchObject({
      conversation: chatId,
      status: "timeout",
      canSeeFailure: false,
    });
    expect(process.exitCode).toBe(124);
  });

  test("tells a Dot task to run bridge dot wait again after a timeout", async () => {
    const warnings = vi.spyOn(console, "error").mockImplementation(() => {});

    await reportWaitEnding(
      "0123456789ab",
      { kind: "timeout", canSeeFailure: true },
      undefined,
      false,
      "bridge dot wait",
    );

    expect(String(warnings.mock.calls[0]?.[0])).toContain(
      "Run bridge dot wait 0123456789ab again.",
    );
  });
});
