import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { ChatReply } from "@/chat/ask-chatgpt.ts";
import {
  type AskManyTask,
  askListedTasks,
  loadAskManyTasks,
} from "./ask-many.ts";

describe("askListedTasks", () => {
  test("asks two tasks in order", async () => {
    const tasks = [createAskManyTask("first"), createAskManyTask("second")];
    const replies = await askListedTasks(tasks, async function askOne(task) {
      return createChatReply(task.prompt);
    });

    expect(replies).toEqual([
      createChatReply("first"),
      createChatReply("second"),
    ]);
  });

  test("stops the list when a task throws", async () => {
    const tasks = [
      createAskManyTask("first"),
      createAskManyTask("second"),
      createAskManyTask("third"),
    ];
    const finishedPrompts: string[] = [];

    await expect(
      askListedTasks(tasks, async function askOne(task) {
        if (task.prompt == "second") {
          throw new Error("second task failed");
        }

        if (task.prompt == "third") {
          throw new Error("third task ran");
        }

        finishedPrompts.push(task.prompt);

        return createChatReply(task.prompt);
      }),
    ).rejects.toThrow("second task failed");
    expect(finishedPrompts).toEqual(["first"]);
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

function createChatReply(prompt: string): ChatReply {
  return {
    provider: "chatgpt",
    reply: prompt,
    conversationUrl: `https://chatgpt.com/c/${prompt}`,
  };
}
