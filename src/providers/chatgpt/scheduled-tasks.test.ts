import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { createIdleTab } from "../../browser/idle-tab.ts";
import {
  askChatGptToScheduleTask,
  listScheduledTasks,
} from "./scheduled-tasks.ts";

describe("listScheduledTasks", () => {
  test("opens the scheduled page and returns its titles", async () => {
    const opened: string[] = [];
    const page = createIdleTab({
      async goto(address: string) {
        opened.push(address);
      },
      async evaluate() {
        return ["Morning brief", "Weekly review"] as never;
      },
    });

    await expect(listScheduledTasks(page)).resolves.toEqual([
      { title: "Morning brief" },
      { title: "Weekly review" },
    ]);
    expect(opened).toEqual(["https://chatgpt.com/scheduled"]);
  });

  test("throws when the scheduled list is missing", async () => {
    const page = createIdleTab({
      url() {
        return "https://chatgpt.com/scheduled";
      },
      async evaluate() {
        return "missing" as never;
      },
    });

    await expect(listScheduledTasks(page)).rejects.toThrow(
      "Could not find the scheduled task list on this ChatGPT page.",
    );
  });
});

describe("askChatGptToScheduleTask", () => {
  test("sends a setup prompt that names the task", async () => {
    const filled: string[] = [];
    const clicked: string[][] = [];
    const page = createSendingPage(filled, clicked, true);

    await askChatGptToScheduleTask(
      page,
      "Morning brief",
      "Summarize overnight mail",
      "every morning",
    );

    expect(filled).toEqual([
      'Set up a ChatGPT scheduled task named "Morning brief": Summarize overnight mail. Schedule it to run every morning.',
    ]);
    expect(clicked[0]).toContain('button[data-testid="send-button"]');
  });

  test("throws when the composer is missing", async () => {
    const filled: string[] = [];
    const page = createSendingPage(filled, [], false);

    await expect(
      askChatGptToScheduleTask(
        page,
        "Morning brief",
        "Summarize overnight mail",
        "every morning",
      ),
    ).rejects.toThrow("ChatGPT composer was not found");
    expect(filled).toEqual([
      'Set up a ChatGPT scheduled task named "Morning brief": Summarize overnight mail. Schedule it to run every morning.',
    ]);
  });
});

function createSendingPage(
  filled: string[],
  clicked: string[][],
  didFill: boolean,
): ChromeTab {
  return createIdleTab({
    async fill(_selectors, prompt) {
      filled.push(prompt);

      return didFill;
    },
    async evaluate() {
      return "ready" as never;
    },
    async clickFirst(selectors) {
      clicked.push([...selectors]);

      return true;
    },
  });
}
