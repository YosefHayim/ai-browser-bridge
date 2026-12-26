import { describe, expect, test } from "vitest";
import {
  pickAddedDotTaskAnswer,
  pickDotListAnswer,
  pickDotQueueAction,
  pickDotStatusAnswer,
} from "@/background-chrome/dot/call.ts";

describe("pickDotQueueAction", () => {
  test("reads each action", () => {
    expect(
      pickDotQueueAction({ name: "add", prompt: "Check the mail." }),
    ).toEqual({
      name: "add",
      prompt: "Check the mail.",
    });
    expect(
      pickDotQueueAction({ name: "status", task: "0123456789ab" }),
    ).toEqual({
      name: "status",
      task: "0123456789ab",
    });
    expect(
      pickDotQueueAction({ name: "remove", task: "0123456789ab" }),
    ).toEqual({
      name: "remove",
      task: "0123456789ab",
    });
    expect(pickDotQueueAction({ name: "list" })).toEqual({ name: "list" });
    expect(pickDotQueueAction({ name: "resume" })).toEqual({ name: "resume" });
    expect(pickDotQueueAction({ name: "clear" })).toEqual({ name: "clear" });
  });

  test.each([
    ["a path", "../../etc/passwd"],
    ["a dot", "."],
    ["a slash", "0123456789a/"],
    ["capital letters", "0123456789AB"],
    ["too few characters", "0123456789a"],
    ["too many characters", "0123456789abc"],
    ["a number", 123456789012],
    ["nothing", undefined],
  ])("refuses a task id with %s", (_caseName, badTaskId) => {
    expect(() =>
      pickDotQueueAction({ name: "status", task: badTaskId }),
    ).toThrow("Dot task id it could not read");
    expect(() =>
      pickDotQueueAction({ name: "remove", task: badTaskId }),
    ).toThrow("Dot task id it could not read");
  });

  test("refuses an add with no prompt, and an action it does not know", () => {
    expect(() => pickDotQueueAction({ name: "add" })).toThrow(
      "without a prompt",
    );
    expect(() => pickDotQueueAction({ name: "add", prompt: 5 })).toThrow(
      "without a prompt",
    );
    expect(() => pickDotQueueAction({ name: "explode" })).toThrow(
      "Dot action it could not read",
    );
    expect(() => pickDotQueueAction(null)).toThrow(
      "Dot action it could not read",
    );
  });
});

describe("the answers the background process gives", () => {
  test("reads an added task", () => {
    expect(
      pickAddedDotTaskAnswer({ task: "0123456789ab", position: 2 }),
    ).toEqual({
      task: "0123456789ab",
      position: 2,
    });
    expect(() => pickAddedDotTaskAnswer({ task: 5 })).toThrow("could not read");
    expect(() =>
      pickAddedDotTaskAnswer({ task: "../../etc/passwd", position: 1 }),
    ).toThrow("could not read");
    expect(() =>
      pickAddedDotTaskAnswer({ task: "ABCDEF123456", position: 1 }),
    ).toThrow("could not read");
  });

  test("reads each kind of status", () => {
    expect(pickDotStatusAnswer({ kind: "missing" })).toEqual({
      kind: "missing",
    });
    expect(pickDotStatusAnswer({ kind: "busy", reason: "later" })).toEqual({
      kind: "busy",
      reason: "later",
    });
    expect(
      pickDotStatusAnswer({
        kind: "task",
        status: "done",
        queuePaused: false,
        pauseReason: null,
        error: null,
        answer: {
          words: "Done.",
          choices: ["Thanks", 5],
          messageIds: ["m1"],
          wasCut: true,
          pageUrl: "https://chatgpt.com/dots/x",
        },
      }),
    ).toEqual({
      kind: "task",
      status: "done",
      queuePaused: false,
      pauseReason: null,
      error: null,
      answer: {
        words: "Done.",
        choices: ["Thanks"],
        messageIds: ["m1"],
        wasCut: true,
        pageUrl: "https://chatgpt.com/dots/x",
      },
    });
  });

  test("refuses a status it cannot read", () => {
    expect(() =>
      pickDotStatusAnswer({
        kind: "task",
        status: "exploded",
        queuePaused: false,
      }),
    ).toThrow("could not read");
    expect(() => pickDotStatusAnswer({ kind: "task", status: "done" })).toThrow(
      "could not read",
    );
    expect(() => pickDotStatusAnswer(null)).toThrow("could not read");
  });

  test("reads a list", () => {
    expect(
      pickDotListAnswer({
        queuePaused: true,
        pauseReason: "failed",
        tasks: [{ id: "a", status: "queued", createdAt: 5, promptStart: "p" }],
      }),
    ).toEqual({
      queuePaused: true,
      pauseReason: "failed",
      tasks: [{ id: "a", status: "queued", createdAt: 5, promptStart: "p" }],
    });
    expect(() =>
      pickDotListAnswer({ queuePaused: true, tasks: [{ id: 1 }] }),
    ).toThrow("could not read");
  });
});
