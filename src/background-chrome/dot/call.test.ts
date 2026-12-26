import { describe, expect, test } from "vitest";
import {
  parseAddedDotTaskAnswer,
  parseDotListAnswer,
  parseDotQueueAction,
  parseDotStatusAnswer,
} from "@/background-chrome/dot/call.ts";

describe("parseDotQueueAction", () => {
  test("reads each action", () => {
    expect(
      parseDotQueueAction({ name: "add", prompt: "Check the mail." }),
    ).toEqual({
      name: "add",
      prompt: "Check the mail.",
    });
    expect(
      parseDotQueueAction({ name: "status", task: "0123456789ab" }),
    ).toEqual({
      name: "status",
      task: "0123456789ab",
    });
    expect(
      parseDotQueueAction({ name: "remove", task: "0123456789ab" }),
    ).toEqual({
      name: "remove",
      task: "0123456789ab",
    });
    expect(parseDotQueueAction({ name: "list" })).toEqual({ name: "list" });
    expect(parseDotQueueAction({ name: "resume" })).toEqual({ name: "resume" });
    expect(parseDotQueueAction({ name: "clear" })).toEqual({ name: "clear" });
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
      parseDotQueueAction({ name: "status", task: badTaskId }),
    ).toThrow("Dot task id it could not read");
    expect(() =>
      parseDotQueueAction({ name: "remove", task: badTaskId }),
    ).toThrow("Dot task id it could not read");
  });

  test("refuses an add with no prompt, and an action it does not know", () => {
    expect(() => parseDotQueueAction({ name: "add" })).toThrow(
      "without a prompt",
    );
    expect(() => parseDotQueueAction({ name: "add", prompt: 5 })).toThrow(
      "without a prompt",
    );
    expect(() => parseDotQueueAction({ name: "explode" })).toThrow(
      "Dot action it could not read",
    );
    expect(() => parseDotQueueAction(null)).toThrow(
      "Dot action it could not read",
    );
  });
});

describe("the answers the background process gives", () => {
  test("reads an added task", () => {
    expect(
      parseAddedDotTaskAnswer({ task: "0123456789ab", position: 2 }),
    ).toEqual({
      task: "0123456789ab",
      position: 2,
    });
    expect(() => parseAddedDotTaskAnswer({ task: 5 })).toThrow(
      "could not read",
    );
    expect(() =>
      parseAddedDotTaskAnswer({ task: "../../etc/passwd", position: 1 }),
    ).toThrow("could not read");
    expect(() =>
      parseAddedDotTaskAnswer({ task: "ABCDEF123456", position: 1 }),
    ).toThrow("could not read");
  });

  test("reads each kind of status", () => {
    expect(parseDotStatusAnswer({ kind: "missing" })).toEqual({
      kind: "missing",
    });
    expect(parseDotStatusAnswer({ kind: "busy", reason: "later" })).toEqual({
      kind: "busy",
      reason: "later",
    });
    expect(
      parseDotStatusAnswer({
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
      parseDotStatusAnswer({
        kind: "task",
        status: "exploded",
        queuePaused: false,
      }),
    ).toThrow("could not read");
    expect(() =>
      parseDotStatusAnswer({ kind: "task", status: "done" }),
    ).toThrow("could not read");
    expect(() => parseDotStatusAnswer(null)).toThrow("could not read");
  });

  test("reads a list", () => {
    expect(
      parseDotListAnswer({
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
      parseDotListAnswer({ queuePaused: true, tasks: [{ id: 1 }] }),
    ).toThrow("could not read");
  });
});
