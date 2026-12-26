import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { describe, expect, test } from "vitest";
import type { ChatReply } from "@/chat/ask-chatgpt.ts";
import {
  checkAnswerLabels,
  prepareAnswerFolder,
  saveAnswerInFolder,
} from "./answer-files.ts";
import {
  type AskManyAnswer,
  askForAnswer,
  askListedTasks,
  sendTaskWithoutWaiting,
} from "./ask-tasks.ts";
import { type AskManyTask, loadAskManyTasks } from "./load-tasks.ts";

describe("askListedTasks", () => {
  test("keeps the list order when a later task finishes first", async () => {
    const tasks = [createAskManyTask("slow"), createAskManyTask("fast")];
    const answers = await askListedTasks(
      tasks,
      async function answerTask(task) {
        const isSlowTask = task.prompt == "slow";

        if (isSlowTask) {
          await setTimeout(20);
        }

        return task.prompt;
      },
    );

    expect(answers).toEqual(["slow", "fast"]);
  });

  test("asks at most the limit at once", async () => {
    const tasks = ["a", "b", "c", "d", "e", "f"].map(createAskManyTask);
    let askingCount = 0;
    let mostAtOnce = 0;

    await askListedTasks(
      tasks,
      async function answerTask(task) {
        askingCount += 1;
        mostAtOnce = Math.max(mostAtOnce, askingCount);
        await setTimeout(5);
        askingCount -= 1;

        return task.prompt;
      },
      2,
    );

    expect(mostAtOnce).toBe(2);
  });
});

describe("askForAnswer", () => {
  test("turns a reply into an answer", async () => {
    const answer = await askForAnswer(
      createAskManyTask("hello"),
      async function askOne(task) {
        return createChatReply(task.prompt);
      },
    );

    expect(answer).toEqual(createAskManyAnswer("hello"));
  });

  test("turns a failed task into a failed answer", async () => {
    const answer = await askForAnswer(
      createAskManyTask("hello"),
      async function askOne() {
        throw new Error("task failed");
      },
    );

    expect(answer).toEqual({
      provider: "chatgpt",
      ok: false,
      error: "task failed",
    });
  });

  test("puts the task label first in the answer", async () => {
    const task = createAskManyTask("hello");

    task.label = "greeting";

    const answer = await askForAnswer(task, async function askOne() {
      return createChatReply("hello");
    });

    expect(Object.keys(answer)[0]).toBe("label");
    expect(answer).toEqual({
      label: "greeting",
      ...createAskManyAnswer("hello"),
    });
  });
});

describe("sendTaskWithoutWaiting", () => {
  test("prints the label, conversation and url of a sent task", async () => {
    const task = createAskManyTask("hello");

    task.label = "first";

    const answer = await sendTaskWithoutWaiting(task, async function sendOne() {
      return { conversation: "abc", url: "https://chatgpt.com/c/abc" };
    });

    expect(answer).toEqual({
      label: "first",
      ok: true,
      conversation: "abc",
      url: "https://chatgpt.com/c/abc",
    });
  });

  test("turns a failed send into a failed answer", async () => {
    const answer = await sendTaskWithoutWaiting(
      createAskManyTask("hello"),
      async function sendOne() {
        throw new Error("not saved");
      },
    );

    expect(answer).toEqual({ ok: false, error: "not saved" });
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
        label: null,
        prompt: "there",
        provider: "claude",
        startNew: false,
        target: {
          query: "kept",
          tools: {
            search: false,
            image: false,
            research: false,
            filePaths: [join(process.cwd(), "notes.txt")],
          },
        },
      },
    ]);
  });

  test("reads label, new, model and reasoning", async () => {
    const tasks = await loadAskManyTasks([
      JSON.stringify([
        {
          label: "market",
          prompt: "research",
          new: true,
          model: "Thinking",
          reasoning: "High",
        },
      ]),
    ]);

    expect(tasks).toEqual([
      {
        label: "market",
        prompt: "research",
        provider: "chatgpt",
        startNew: true,
        target: { model: "Thinking", reasoning: "High" },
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
          label: null,
          prompt: "from file",
          provider: "chatgpt",
          startNew: false,
          target: { query: "Bridge notes" },
        },
      ]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("reads search and research for a site that has them", async () => {
    const tasks = await loadAskManyTasks([
      JSON.stringify([
        {
          prompt: "facts",
          provider: "perplexity",
          search: true,
          research: true,
        },
        {
          prompt: "check",
          provider: "gemini",
          search: true,
          filePaths: ["notes.txt"],
        },
      ]),
    ]);

    expect(
      tasks.map(function pickTarget(task) {
        return task.target;
      }),
    ).toEqual([
      { tools: { search: true, image: false, research: true } },
      {
        tools: {
          search: true,
          image: false,
          research: false,
          filePaths: [join(process.cwd(), "notes.txt")],
        },
      },
    ]);
  });

  test("sends no tools when every switch is off", async () => {
    const tasks = await loadAskManyTasks([
      JSON.stringify([{ prompt: "hi", search: false, research: false }]),
    ]);

    expect(tasks[0]?.target).toEqual({});
  });

  test("throws when search is not true or false", async () => {
    const taskList = JSON.stringify([{ prompt: "hi", search: "yes" }]);

    await expect(loadAskManyTasks([taskList])).rejects.toThrow(
      'Ask-many task 1 needs "search" as true or false.',
    );
  });

  test("throws when research is not true or false", async () => {
    const taskList = JSON.stringify([
      { prompt: "hi", provider: "perplexity", research: 1 },
    ]);

    await expect(loadAskManyTasks([taskList])).rejects.toThrow(
      'Ask-many task 1 needs "research" as true or false.',
    );
  });

  test("throws when a site has no search", async () => {
    const taskList = JSON.stringify([
      { prompt: "hi", provider: "claude", search: true },
    ]);

    await expect(loadAskManyTasks([taskList])).rejects.toThrow(
      "Claude ask does not take --search.",
    );
  });

  test("throws when a site has no research", async () => {
    const taskList = JSON.stringify([
      { prompt: "hi", provider: "gemini", research: true },
    ]);

    await expect(loadAskManyTasks([taskList])).rejects.toThrow(
      "Gemini ask does not take --research.",
    );
  });

  test("refuses the whole list when a later task asks for a missing tool", async () => {
    const taskList = JSON.stringify([
      { prompt: "fine", provider: "perplexity", search: true },
      { prompt: "bad", provider: "claude", research: true },
    ]);

    await expect(loadAskManyTasks([taskList])).rejects.toThrow(
      "Claude ask does not take --research.",
    );
  });

  test("still refuses search when the file list is empty", async () => {
    const taskList = JSON.stringify([
      { prompt: "hi", provider: "claude", filePaths: [], search: true },
    ]);

    await expect(loadAskManyTasks([taskList])).rejects.toThrow(
      "Claude ask does not take --search.",
    );
  });

  test("throws when a task has both new and conversation", async () => {
    const taskList = JSON.stringify([
      { prompt: "hi", new: true, conversation: "kept" },
    ]);

    await expect(loadAskManyTasks([taskList])).rejects.toThrow(
      'Ask-many task 1 has both "new" and "conversation". Pick one.',
    );
  });

  test("throws when new is not true or false", async () => {
    const taskList = JSON.stringify([{ prompt: "hi", new: "yes" }]);

    await expect(loadAskManyTasks([taskList])).rejects.toThrow(
      'Ask-many task 1 needs "new" as true or false.',
    );
  });

  test("throws on a misspelled field", async () => {
    const taskList = JSON.stringify([{ prompt: "hi", reasonng: "High" }]);

    await expect(loadAskManyTasks([taskList])).rejects.toThrow(
      'Ask-many task 1 has an unknown field "reasonng".',
    );
  });

  test("throws when a site has no reasoning choice", async () => {
    const taskList = JSON.stringify([
      { prompt: "hi", provider: "gemini", reasoning: "High" },
    ]);

    await expect(loadAskManyTasks([taskList])).rejects.toThrow(
      "Gemini ask does not take --reasoning.",
    );
  });

  test("keeps the reasoning level of a Claude task", async () => {
    const taskList = JSON.stringify([
      { prompt: "hi", provider: "claude", reasoning: "High" },
    ]);

    const tasks = await loadAskManyTasks([taskList]);

    expect(tasks[0]?.target?.reasoning).toBe("High");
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

describe("checkAnswerLabels", () => {
  test("accepts one distinct label per task", () => {
    const tasks = [createLabeledTask("part-a"), createLabeledTask("Part B 2")];

    expect(() => checkAnswerLabels(tasks)).not.toThrow();
  });

  test("refuses a task with no label", () => {
    const tasks = [createLabeledTask("part-a"), createAskManyTask("no label")];

    expect(() => checkAnswerLabels(tasks)).toThrow(
      'needs a "label" on every task. Task 2 has none',
    );
  });

  test.each([
    ["an empty label", ""],
    ["a blank label", "   "],
    ["a single dot", "."],
    ["a forward slash", "notes/part"],
    ["a backslash", "notes\\part"],
    ["a parent folder", ".."],
    ["a parent folder inside a path", "../escape"],
    ["a null character", "part\0a"],
  ])("refuses %s", (_caseName, label) => {
    expect(() => checkAnswerLabels([createLabeledTask(label)])).toThrow(
      "cannot be a file name",
    );
  });

  test("refuses a label used twice, whatever its letter case", () => {
    const tasks = [createLabeledTask("Part-A"), createLabeledTask("part-a")];

    expect(() => checkAnswerLabels(tasks)).toThrow("is used twice");
  });

  test("refuses a label that differs only by spaces around it", () => {
    const tasks = [createLabeledTask("part-a"), createLabeledTask(" part-a ")];

    expect(() => checkAnswerLabels(tasks)).toThrow("is used twice");
  });

  test("refuses one letter written in two Unicode forms twice", () => {
    const tasks = [createLabeledTask("café"), createLabeledTask("café")];

    expect(() => checkAnswerLabels(tasks)).toThrow("is used twice");
  });

  test.each([
    ["a dot inside the name", "notes.md"],
    ["a colon", "part:a"],
    ["an asterisk", "part*"],
    ["a control character", "part\u0007a"],
    ["a label over 100 characters", "a".repeat(101)],
  ])("refuses %s", (_caseName, label) => {
    expect(() => checkAnswerLabels([createLabeledTask(label)])).toThrow(
      "cannot be a file name",
    );
  });

  test("accepts letters of other languages", () => {
    expect(() =>
      checkAnswerLabels([createLabeledTask("דף נחיתה 2")]),
    ).not.toThrow();
  });

  test.each(["CON", "nul", "Com1", "LPT9", "aux", "prn"])(
    "refuses the Windows reserved name %s",
    (label) => {
      expect(() => checkAnswerLabels([createLabeledTask(label)])).toThrow(
        "Windows reserves",
      );
    },
  );

  test("refuses a reserved Windows name written with a superscript digit", () => {
    expect(() => checkAnswerLabels([createLabeledTask("COM¹")])).toThrow(
      "is a name Windows reserves",
    );
  });

  test("refuses a label whose file name would pass 200 bytes", () => {
    // Each of these letters takes 3 bytes, so 100 of them make 300 bytes.
    const longChineseLabel = "字".repeat(100);

    expect(() =>
      checkAnswerLabels([createLabeledTask(longChineseLabel)]),
    ).toThrow("at most 200 bytes");
  });
});

describe("prepareAnswerFolder", () => {
  test("refuses a label whose file name is a folder, before anything is sent", async () => {
    const answerFolder = await mkdtemp(join(tmpdir(), "ask-many-out-"));

    try {
      await mkdir(join(answerFolder, "part-a.md"));

      await expect(
        prepareAnswerFolder([createLabeledTask("part-a")], answerFolder),
      ).rejects.toThrow("a folder with that name");
    } finally {
      await rm(answerFolder, { recursive: true, force: true });
    }
  });

  test("lets an existing file be overwritten and keeps the folder mode", async () => {
    const answerFolder = await mkdtemp(join(tmpdir(), "ask-many-out-"));

    try {
      await chmod(answerFolder, 0o755);
      await writeFile(join(answerFolder, "part-a.md"), "old");

      await prepareAnswerFolder([createLabeledTask("part-a")], answerFolder);
      await saveAnswerInFolder(
        "part-a",
        { provider: "claude", ok: true, reply: "new" },
        answerFolder,
      );

      expect(await readFile(join(answerFolder, "part-a.md"), "utf8")).toBe(
        "new\n",
      );
      expect((await stat(answerFolder)).mode & 0o777).toBe(0o755);
    } finally {
      await rm(answerFolder, { recursive: true, force: true });
    }
  });
});

describe("saveAnswerInFolder", () => {
  test("saves the reply as <label>.md and summarizes without the reply", async () => {
    const answerFolder = await mkdtemp(join(tmpdir(), "ask-many-out-"));

    try {
      const summary = await saveAnswerInFolder(
        "part-a",
        {
          provider: "claude",
          ok: true,
          reply: "```json\n[1]\n```\n\nDone.",
          conversationUrl: "https://claude.ai/chat/abc",
        },
        answerFolder,
      );
      const filePath = join(answerFolder, "part-a.md");

      expect(summary).toEqual({
        label: "part-a",
        provider: "claude",
        ok: true,
        file: filePath,
        conversationUrl: "https://claude.ai/chat/abc",
      });
      expect(await readFile(filePath, "utf8")).toBe(
        "```json\n[1]\n```\n\nDone.\n",
      );

      const savedFile = await stat(filePath);

      expect(savedFile.mode & 0o777).toBe(0o600);
    } finally {
      await rm(answerFolder, { recursive: true, force: true });
    }
  });

  test("names the error of a failed task and saves no file", async () => {
    const answerFolder = await mkdtemp(join(tmpdir(), "ask-many-out-"));

    try {
      const summary = await saveAnswerInFolder(
        "part-b",
        { provider: "gemini", ok: false, error: "task failed" },
        answerFolder,
      );

      expect(summary).toEqual({
        label: "part-b",
        provider: "gemini",
        ok: false,
        error: "task failed",
      });
      await expect(stat(join(answerFolder, "part-b.md"))).rejects.toThrow();
    } finally {
      await rm(answerFolder, { recursive: true, force: true });
    }
  });

  test("marks the task failed when the file cannot be saved", async () => {
    const answerFolder = await mkdtemp(join(tmpdir(), "ask-many-out-"));

    await rm(answerFolder, { recursive: true, force: true });

    const summary = await saveAnswerInFolder(
      "part-c",
      { provider: "claude", ok: true, reply: "text" },
      answerFolder,
    );

    expect(summary.ok).toBe(false);
    expect(summary.file).toBeUndefined();
    expect(summary.reply).toBe("text");
    expect(summary.error).toContain("Could not save the reply");
  });
});

function createLabeledTask(label: string): AskManyTask {
  const task = createAskManyTask(label);

  task.label = label;

  return task;
}

function createAskManyTask(prompt: string): AskManyTask {
  return {
    label: null,
    prompt,
    provider: "chatgpt",
    startNew: false,
    target: {},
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
