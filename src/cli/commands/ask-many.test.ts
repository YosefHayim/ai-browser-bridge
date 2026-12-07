import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { describe, expect, test } from "vitest";
import type { ChatReply } from "@/chat/ask-chatgpt.ts";
import {
  type AskManyAnswer,
  type AskManyTask,
  askListedTasks,
  loadAskManyTasks,
} from "./ask-many.ts";

describe("askListedTasks", () => {
  test("keeps the list order when a later task finishes first", async () => {
    const tasks = [createAskManyTask("slow"), createAskManyTask("fast")];
    const answers = await askListedTasks(tasks, async function askOne(task) {
      const isSlowTask = task.prompt == "slow";

      if (isSlowTask) await setTimeout(20);

      return createChatReply(task.prompt);
    });

    expect(answers).toEqual([
      createAskManyAnswer("slow"),
      createAskManyAnswer("fast"),
    ]);
  });

  test("turns a failed task into a failed answer and finishes the rest", async () => {
    const tasks = [
      createAskManyTask("first"),
      createAskManyTask("second"),
      createAskManyTask("third"),
    ];
    const answers = await askListedTasks(tasks, async function askOne(task) {
      const isFailingTask = task.prompt == "second";

      if (isFailingTask) throw new Error("second task failed");

      return createChatReply(task.prompt);
    });

    expect(answers).toEqual([
      createAskManyAnswer("first"),
      { provider: "chatgpt", ok: false, error: "second task failed" },
      createAskManyAnswer("third"),
    ]);
  });

  test("asks at most the limit at once", async () => {
    const tasks = ["a", "b", "c", "d", "e", "f"].map(createAskManyTask);
    let askingCount = 0;
    let mostAtOnce = 0;

    await askListedTasks(
      tasks,
      async function askOne(task) {
        askingCount += 1;
        mostAtOnce = Math.max(mostAtOnce, askingCount);
        await setTimeout(5);
        askingCount -= 1;

        return createChatReply(task.prompt);
      },
      2,
    );

    expect(mostAtOnce).toBe(2);
  });
});

describe("loadAskManyTasks", () => {
  test("reads an inline list", async () => {
    const tasks = await loadAskManyTasks([
      JSON.stringify([
        { prompt: "hello" },
        {
          prompt: "there",
          provider: "claude",
          conversation: "kept",
          filePaths: ["notes.txt"],
        },
      ]),
    ]);

    expect(tasks).toEqual([
      createAskManyTask("hello"),
      {
        prompt: "there",
        provider: "claude",
        conversation: "kept",
        filePaths: ["notes.txt"],
      },
    ]);
  });

  test("reads a list from a file", async () => {
    const directory = await mkdtemp(join(tmpdir(), "bridge-ask-many-"));
    const listPath = join(directory, "tasks.json");

    try {
      await writeFile(
        listPath,
        JSON.stringify([{ prompt: "from file", conversation: "Bridge notes" }]),
        "utf8",
      );

      const tasks = await loadAskManyTasks([listPath]);

      expect(tasks).toEqual([
        {
          prompt: "from file",
          provider: "chatgpt",
          conversation: "Bridge notes",
          filePaths: null,
        },
      ]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("throws when a task has no prompt", async () => {
    const taskList = JSON.stringify([{ prompt: "ok" }, { provider: "claude" }]);

    await expect(loadAskManyTasks([taskList])).rejects.toThrow(
      "Ask-many task 2 needs a prompt.",
    );
  });

  test("throws when the list is not an array", async () => {
    await expect(loadAskManyTasks(['{"prompt":"hello"}'])).rejects.toThrow(
      "Ask-many needs a JSON array.",
    );
  });

  test("throws when the list is missing", async () => {
    await expect(loadAskManyTasks([])).rejects.toThrow(
      "Pass one ask-many list.",
    );
  });
});

function createAskManyTask(prompt: string): AskManyTask {
  return {
    prompt,
    provider: "chatgpt",
    conversation: null,
    filePaths: null,
  };
}

function createAskManyAnswer(prompt: string): AskManyAnswer {
  return {
    provider: "chatgpt",
    ok: true,
    reply: prompt,
    conversationUrl: `https://chatgpt.com/c/${prompt}`,
  };
}

function createChatReply(prompt: string): ChatReply {
  return {
    provider: "chatgpt",
    reply: prompt,
    conversationUrl: `https://chatgpt.com/c/${prompt}`,
  };
}
