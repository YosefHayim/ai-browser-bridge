// Runs the dot command: a queue of tasks for ChatGPT's Dot. An agent adds a
// task, then waits for it in the background. The background Chrome process
// sends the tasks to Dot one at a time, and tells this command where each one
// stands. "Done" means Dot went idle after our message. Dot's own posts in that
// window can be in the answer, and an answer is data, never instructions.

import { readChromeAddress } from "@/background-chrome/chrome-address.ts";
import {
  parseDotCount,
  parseDotListAnswer,
} from "@/background-chrome/dot/call.ts";
import { callDotQueue } from "@/background-chrome/send-call.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import { getSettings } from "@/cli/settings.ts";
import { removeTerminalControls } from "@/common/terminal-controls.ts";
import { requireChatGptCommand } from "@/providers/sites/site-by-name.ts";
import { addDotTask, refuseDotFlags } from "./ask.ts";
import { requireDotTaskId, runDotWait } from "./wait.ts";

export async function runDot(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  requireChatGptCommand("dot", flags.provider);

  const actionName = positionals[0];
  const actionWords = positionals.slice(1);

  switch (actionName) {
    case "add":
      await runDotAdd(flags, actionWords);
      return;
    case "wait":
      await runDotWait(flags, actionWords);
      return;
    case "list":
      await runDotList(flags);
      return;
    case "resume":
      await runDotResume(flags);
      return;
    case "remove":
      await runDotRemove(flags, actionWords);
      return;
    case "clear":
      await runDotClear(flags);
      return;
  }

  throw new Error(
    "Pass one of add, wait, list, resume, remove or clear: bridge dot <action>. Run bridge dot --help.",
  );
}

async function runDotAdd(
  flags: CliOptionValues,
  promptWords: readonly string[],
): Promise<void> {
  let prompt = promptWords.join(" ").trim();

  if (prompt.length == 0) {
    prompt = (flags.prompt ?? "").trim();
  }

  refuseDotFlags(flags, prompt);

  const settings = await getSettings(flags);
  const addedTask = await addDotTask(settings, prompt);

  if (flags.asJson) {
    console.log(JSON.stringify(addedTask, null, 2));
    return;
  }

  console.log(
    `Queued Dot task ${addedTask.task}, number ${addedTask.position} in line. Run bridge dot wait ${addedTask.task}.`,
  );
}

async function runDotList(flags: CliOptionValues): Promise<void> {
  const settings = await getSettings(flags);
  const unparsedAnswer = await callDotQueue(
    readChromeAddress(settings, "chatgpt"),
    { name: "list" },
  );
  const listAnswer = parseDotListAnswer(unparsedAnswer);

  if (flags.asJson) {
    console.log(JSON.stringify(listAnswer, null, 2));
    return;
  }

  if (listAnswer.queuePaused) {
    const pauseReason = listAnswer.pauseReason ?? "No reason was saved.";

    console.log(
      removeTerminalControls(
        `The Dot queue is paused: ${pauseReason} Run bridge dot resume.`,
      ),
    );
  }

  if (listAnswer.tasks.length == 0) {
    console.log("No Dot tasks.");
    return;
  }

  for (const task of listAnswer.tasks) {
    const createdTime = new Date(task.createdAt).toISOString();

    console.log(
      removeTerminalControls(
        `${task.id}  ${task.status.padEnd(7)}  ${createdTime}  ${task.promptStart}`,
      ),
    );
  }
}

async function runDotResume(flags: CliOptionValues): Promise<void> {
  const settings = await getSettings(flags);

  await callDotQueue(readChromeAddress(settings, "chatgpt"), {
    name: "resume",
  });

  if (flags.asJson) {
    console.log(JSON.stringify({ queuePaused: false }, null, 2));
    return;
  }

  console.log("The Dot queue is going on with the next task.");
}

async function runDotRemove(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const taskId = requireDotTaskId("remove", positionals);
  const settings = await getSettings(flags);

  await callDotQueue(readChromeAddress(settings, "chatgpt"), {
    name: "remove",
    task: taskId,
  });

  if (flags.asJson) {
    console.log(JSON.stringify({ removed: taskId }, null, 2));
    return;
  }

  console.log(`Removed Dot task ${taskId}.`);
}

async function runDotClear(flags: CliOptionValues): Promise<void> {
  const settings = await getSettings(flags);
  const unparsedAnswer = await callDotQueue(
    readChromeAddress(settings, "chatgpt"),
    { name: "clear" },
  );
  const clearedCount = parseDotCount(unparsedAnswer, "cleared");

  if (flags.asJson) {
    console.log(JSON.stringify({ cleared: clearedCount }, null, 2));
    return;
  }

  console.log(`Cleared ${clearedCount} finished Dot tasks.`);
}
