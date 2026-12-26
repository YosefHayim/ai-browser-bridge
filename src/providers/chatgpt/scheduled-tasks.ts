// Lists the scheduled tasks on ChatGPT's scheduled page and asks the open chat to create one.
// The list is the row titles at chatgpt.com/scheduled. Create sends a setup prompt that names the task.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { sendPrompt } from "./chatgpt-composer.ts";

export interface ScheduledTask {
  title: string;
}

const scheduledAddress = "https://chatgpt.com/scheduled";
const scheduledPageSettleMilliseconds = 1_200;

export async function listScheduledTasks(
  page: ChromeTab,
): Promise<ScheduledTask[]> {
  const isScheduledPage = page.url().startsWith(scheduledAddress);

  if (isScheduledPage == false) {
    await page.goto(scheduledAddress);
    await setTimeout(scheduledPageSettleMilliseconds);
  }

  const titles = await page.evaluate(getScheduledTaskTitles);

  if (titles == "missing" || Array.isArray(titles) == false) {
    throw new Error(
      "Could not find the scheduled task list on this ChatGPT page.",
    );
  }

  const tasks: ScheduledTask[] = [];

  for (const title of titles) {
    if (typeof title != "string") {
      continue;
    }

    if (title.length == 0) {
      continue;
    }

    if (hasScheduledTitle(tasks, title)) {
      continue;
    }

    tasks.push({ title });
  }

  return tasks;
}

export async function askChatGptToScheduleTask(
  page: ChromeTab,
  title: string,
  prompt: string,
  when: string,
): Promise<void> {
  const taskTitle = title.trim();
  const taskPrompt = prompt.trim();
  const taskWhen = when.trim();
  const isTaskIncomplete =
    taskTitle.length == 0 || taskPrompt.length == 0 || taskWhen.length == 0;

  if (isTaskIncomplete) {
    throw new Error("Scheduled task needs a title, a prompt, and a time.");
  }

  const setupPrompt = createScheduledTaskPrompt(
    taskTitle,
    taskPrompt,
    taskWhen,
  );

  await sendPrompt(page, setupPrompt);
}

function createScheduledTaskPrompt(
  taskTitle: string,
  taskPrompt: string,
  taskWhen: string,
): string {
  return `Set up a ChatGPT scheduled task named "${taskTitle}": ${taskPrompt}. Schedule it to run ${taskWhen}.`;
}

function hasScheduledTitle(
  tasks: readonly ScheduledTask[],
  title: string,
): boolean {
  for (const task of tasks) {
    if (task.title == title) {
      return true;
    }
  }

  return false;
}

function getScheduledTaskTitles(): string[] | "missing" {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  // A row title collapses the same way: "Morning\n  brief" becomes "Morning brief".
  const taskList = document.querySelector('main, [role="main"]');

  if (taskList == null) {
    return "missing";
  }

  const taskLines = taskList.querySelectorAll('[role="row"], li, article');
  const titles: string[] = [];
  let collapsedTitle = "";
  let wasPreviousSpace = false;
  let titleNode: Element | null = null;
  let spacedTitle = "";

  for (const taskLine of taskLines) {
    titleNode = taskLine.querySelector('[role="gridcell"], h2, h3, a');

    if (titleNode == null) {
      titleNode = taskLine;
    }

    spacedTitle = titleNode.textContent ?? "";
    collapsedTitle = "";
    wasPreviousSpace = false;

    for (const character of spacedTitle) {
      const space = " \n\r\t\f\v\u00a0".includes(character);

      if (space) {
        wasPreviousSpace = collapsedTitle.length > 0;
        continue;
      }

      if (wasPreviousSpace) {
        collapsedTitle += " ";
      }

      wasPreviousSpace = false;
      collapsedTitle += character;
    }

    if (collapsedTitle.length == 0) {
      continue;
    }

    if (titles.includes(collapsedTitle)) {
      continue;
    }

    titles.push(collapsedTitle);
  }

  return titles;
}
