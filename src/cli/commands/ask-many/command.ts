// Asks each task in one list through the same background Chrome process as ask.
// Tasks run at the same time, at most four at once. A new ChatGPT task gets its
// own tab, so up to three ChatGPT chats can reply at once; other tasks for the
// same site wait their turn in the background process. With --detach, each
// ChatGPT task is only sent, and its conversation id prints. Answers print as a
// JSON array in list order. With --out <folder>, each answer is saved as
// <label>.md and only a short summary of each task prints.

import { startBackgroundChromeIfClosed } from "@/background-chrome/start-process.ts";
import { pickTimeout } from "@/cli/commands/ask/timeout.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import { getSettings } from "@/cli/settings.ts";
import { refuseSecretFiles } from "@/common/secret-file.ts";
import {
  pickAnswerFolder,
  prepareAnswerFolder,
  saveAnswersInFolder,
} from "./answer-files.ts";
import {
  type AskManyAnswer,
  askForAnswer,
  askListedTasks,
  askThroughBackgroundChrome,
  type DetachedTaskAnswer,
  sendTaskWithoutWaiting,
  sendThroughBackgroundChrome,
} from "./ask-tasks.ts";
import {
  type AskManyTask,
  loadAskManyTasks,
  refuseUndetachableTasks,
} from "./load-tasks.ts";

export async function runAskMany(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const tasks = await loadAskManyTasks(positionals);
  const isDetached = flags.detach == true;
  const timeoutMs = pickTimeout(flags.timeout);

  if (isDetached) {
    refuseUndetachableTasks(tasks, timeoutMs);
  }

  const answerFolder = pickAnswerFolder(flags.out, isDetached);

  if (answerFolder != null) {
    await prepareAnswerFolder(tasks, answerFolder);
  }

  await refuseSecretTaskFiles(tasks, flags.allowSecretFile ?? false);

  const settings = await getSettings(flags);
  const askSettings = { settings, timeoutMs, isDetached };

  await startBackgroundChromeIfClosed();

  let answers: AskManyAnswer[] | DetachedTaskAnswer[];

  if (isDetached) {
    answers = await askListedTasks(
      tasks,
      function answerSentTask(task: AskManyTask) {
        return sendTaskWithoutWaiting(
          task,
          function sendOne(sentTask: AskManyTask) {
            return sendThroughBackgroundChrome(sentTask, askSettings);
          },
        );
      },
    );
  } else {
    const askedAnswers = await askListedTasks(
      tasks,
      function answerAskedTask(task: AskManyTask) {
        return askForAnswer(task, function askOne(askedTask: AskManyTask) {
          return askThroughBackgroundChrome(askedTask, askSettings);
        });
      },
    );

    if (answerFolder != null) {
      const savedAnswers = await saveAnswersInFolder(
        tasks,
        askedAnswers,
        answerFolder,
      );

      console.log(JSON.stringify(savedAnswers, null, 2));
      process.exitCode = pickExitCode(savedAnswers);
      return;
    }

    answers = askedAnswers;
  }

  console.log(JSON.stringify(answers, null, 2));
  process.exitCode = pickExitCode(answers);
}

// Every task's files are checked before the first task is sent.
async function refuseSecretTaskFiles(
  tasks: readonly AskManyTask[],
  allowSecretFile: boolean,
): Promise<void> {
  for (const task of tasks) {
    const filePaths = task.target.tools?.filePaths;

    if (filePaths == null) {
      continue;
    }

    await refuseSecretFiles(filePaths, allowSecretFile);
  }
}

function pickExitCode(answers: readonly { ok: boolean }[]): number {
  const hasFailedAnswer = answers.some(function isFailedAnswer(answer) {
    return answer.ok == false;
  });

  if (hasFailedAnswer) {
    return 1;
  }

  return 0;
}
