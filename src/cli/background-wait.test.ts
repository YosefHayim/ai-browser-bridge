import { describe, expect, test } from "vitest";
import { listWaitArguments } from "./background-wait.ts";

const noticeTargets = { sendsAnswerToWebhook: false };
const settings = { repoPath: "/repo" };

describe("listWaitArguments", () => {
  test("starts a plain chat wait with the wait command", () => {
    const waitArguments = listWaitArguments({
      conversation: "abc",
      noticeTargets,
      settings,
    });

    expect(waitArguments.slice(-3)).toEqual(["wait", "--", "abc"]);
    expect(waitArguments).toContain("wait");
    expect(waitArguments).not.toContain("dot");
  });

  test("starts a Dot task wait with dot wait, and the id after the flag end", () => {
    const waitArguments = listWaitArguments({
      conversation: "0123456789ab",
      commandWords: ["dot", "wait"],
      timeoutMs: 5_000,
      answerPath: "/tmp/answer.md",
      noticeTargets: { onDoneProgram: "notify", sendsAnswerToWebhook: true },
      settings: { repoPath: "/repo", debugPort: 9333 },
    });
    const dotAt = waitArguments.indexOf("dot");

    expect(waitArguments.slice(dotAt, dotAt + 2)).toEqual(["dot", "wait"]);
    expect(waitArguments).toContain("--timeout=5000");
    expect(waitArguments).toContain("--out=/tmp/answer.md");
    expect(waitArguments).toContain("--on-done=notify");
    expect(waitArguments).toContain("--webhook-answer");
    expect(waitArguments).toContain("--debug-port=9333");
    expect(waitArguments.slice(-2)).toEqual(["--", "0123456789ab"]);
  });
});
