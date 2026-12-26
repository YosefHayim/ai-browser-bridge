import { describe, expect, test } from "vitest";
import type { DotStatusAnswer } from "@/background-chrome/dot/call.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import { refuseDotFlags } from "./ask.ts";
import { pickReplyStatusOfDotTask } from "./wait.ts";

function createAskFlags(overrides: Partial<CliOptionValues>): CliOptionValues {
  return {
    asJson: false,
    startNew: false,
    ...overrides,
  };
}

const doneAnswer = {
  words: "The answer.",
  choices: [],
  messageIds: ["m1"],
  wasCut: false,
  pageUrl: "https://chatgpt.com/dots/x",
};

function createTaskStatus(
  changes: Partial<DotStatusAnswer & { kind: "task" }>,
): DotStatusAnswer {
  return {
    kind: "task",
    status: "queued",
    queuePaused: false,
    pauseReason: null,
    error: null,
    answer: null,
    ...changes,
  } as DotStatusAnswer;
}

describe("refuseDotFlags", () => {
  test("lets a plain Dot ask through, also with --detach", () => {
    expect(() =>
      refuseDotFlags(createAskFlags({ dot: true }), "Hello"),
    ).not.toThrow();
    expect(() =>
      refuseDotFlags(createAskFlags({ dot: true, detach: true }), "Hello"),
    ).not.toThrow();
    expect(() =>
      refuseDotFlags(
        createAskFlags({ dot: true, provider: "chatgpt" }),
        "Hello",
      ),
    ).not.toThrow();
  });

  test.each([
    [{ provider: "claude" }, "--dot stays on ChatGPT."],
    [
      { startNew: true },
      "--dot opens Dot's own page, so it does not take --new or --conversation.",
    ],
    [
      { conversation: "abc" },
      "--dot opens Dot's own page, so it does not take --new or --conversation.",
    ],
    [{ model: "GPT" }, "--dot does not take --model."],
    [
      { search: true, file: ["a.txt"] },
      "--dot does not take --file, --search.",
    ],
  ])("refuses --dot with %j", (extraFlags, message) => {
    expect(() =>
      refuseDotFlags(createAskFlags({ dot: true, ...extraFlags }), "Hello"),
    ).toThrow(message);
  });

  test("refuses a Dot task with no prompt", () => {
    expect(() =>
      refuseDotFlags(createAskFlags({ dot: true }), undefined),
    ).toThrow("A Dot task needs a prompt.");
    expect(() => refuseDotFlags(createAskFlags({ dot: true }), "")).toThrow(
      "A Dot task needs a prompt.",
    );
  });
});

describe("pickReplyStatusOfDotTask", () => {
  test("keeps waiting for a task that is queued, sending or working", () => {
    for (const status of ["queued", "sending", "working"] as const) {
      expect(pickReplyStatusOfDotTask(createTaskStatus({ status }))).toEqual({
        kind: "pending",
        canSeeFailure: true,
      });
    }
  });

  test("gives the answer of a done task", () => {
    expect(
      pickReplyStatusOfDotTask(
        createTaskStatus({ status: "done", answer: doneAnswer }),
      ),
    ).toEqual({ kind: "done", answer: "The answer." });
  });

  test("says when an answer was cut at the size limit", () => {
    const replyStatus = pickReplyStatusOfDotTask(
      createTaskStatus({
        status: "done",
        answer: { ...doneAnswer, wasCut: true },
      }),
    );

    expect(replyStatus.kind == "done" && replyStatus.answer).toContain("cut");
  });

  test("fails with the saved error for a failed task", () => {
    expect(
      pickReplyStatusOfDotTask(
        createTaskStatus({ status: "failed", error: "Dot did not answer." }),
      ),
    ).toEqual({ kind: "failed", error: "Dot did not answer." });
  });

  test("fails a waiting task when the queue is paused, and says how to go on", () => {
    const replyStatus = pickReplyStatusOfDotTask(
      createTaskStatus({
        status: "queued",
        queuePaused: true,
        pauseReason: "Dot task a failed.",
      }),
    );

    expect(replyStatus).toEqual({
      kind: "failed",
      error: "The Dot queue is paused: Dot task a failed.",
    });
  });

  test("fails a task that no longer exists", () => {
    const replyStatus = pickReplyStatusOfDotTask({ kind: "missing" });

    expect(replyStatus.kind).toBe("failed");
  });

  test("passes a busy background process on, so the wait tries again", () => {
    expect(pickReplyStatusOfDotTask({ kind: "busy", reason: "later" })).toEqual(
      {
        kind: "busy",
        reason: "later",
      },
    );
  });
});
