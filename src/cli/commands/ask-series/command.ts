// Runs an ordered list of ChatGPT prompts in one conversation.
// Each finished prompt is saved under .bridge/ask-series, so a stopped run
// continues after the last finished prompt. Images can be saved by label.

import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { pickChromeAddress } from "@/background-chrome/chrome-address.ts";
import { callBackgroundChrome } from "@/background-chrome/send-call.ts";
import { startBackgroundChromeIfClosed } from "@/background-chrome/start-process.ts";
import { pickTimeout } from "@/cli/commands/ask/timeout.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import { getSettings } from "@/cli/settings.ts";
import { refuseSecretFiles } from "@/common/secret-file.ts";
import { requireChatGptCommand } from "@/providers/sites/open-site.ts";
import { askSeriesInOrder } from "./ask-in-order.ts";
import { askPrompt, type SeriesRun } from "./ask-prompt.ts";
import { loadPromptSeries, type PromptSeries } from "./load-prompts.ts";
import {
  listRemainingPrompts,
  loadSeriesProgress,
  pickProgressPath,
  type SeriesProgress,
  saveSeriesProgress,
} from "./progress.ts";

export async function runAskSeries(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  requireChatGptCommand("Ask-series", flags.provider);

  const listPath = pickSeriesListPath(positionals);
  const series = await loadPromptSeries(listPath);

  await refuseSecretPromptFiles(flags, series);

  const run = await prepareSeriesRun(flags, listPath);

  refuseConversationWithEarlierWork(run);
  refuseMovedKeptAnswer(series, run.progress);

  await startBackgroundChromeIfClosed();
  await askSeriesInOrder(
    series,
    run.progress,
    async function askNextPrompt(seriesPrompt, promptText) {
      return askPrompt(run, seriesPrompt, promptText);
    },
    async function saveRunProgress() {
      await saveSeriesProgress(run.progressPath, run.progress);
    },
  );
  await fileConversationInProject(run, series.project);

  const summary = {
    conversationUrl: run.progress.conversationUrl,
    prompts: run.progress.finished,
  };

  console.log(JSON.stringify(summary, null, 2));
}

function pickSeriesListPath(positionals: readonly string[]): string {
  const listPath = positionals[0];
  const hasOneList =
    positionals.length == 1 && listPath != null && listPath.trim().length > 0;

  if (hasOneList == false || listPath == null) {
    throw new Error("Pass the path to one ask-series list file.");
  }

  return resolve(listPath.trim());
}

async function refuseSecretPromptFiles(
  flags: CliOptionValues,
  series: PromptSeries,
): Promise<void> {
  for (const seriesPrompt of series.prompts) {
    if (seriesPrompt.filePaths == null) {
      continue;
    }

    await refuseSecretFiles(
      seriesPrompt.filePaths,
      flags.allowSecretFile ?? false,
    );
  }
}

// --new removes the saved progress here, before it is loaded.
async function prepareSeriesRun(
  flags: CliOptionValues,
  listPath: string,
): Promise<SeriesRun> {
  const settings = await getSettings(flags);
  const timeoutMs = pickTimeout(flags.timeout);
  const progressPath = pickProgressPath(settings.repoPath, listPath);
  let startingConversation: string | null = null;

  if (flags.conversation != null && flags.conversation.length > 0) {
    startingConversation = flags.conversation;
  }

  if (flags.startNew && startingConversation != null) {
    throw new Error("Pass either --new or --conversation.");
  }

  if (flags.startNew) {
    await rm(progressPath, { force: true });
  }

  const progress = await loadSeriesProgress(progressPath);
  let imageFolder: string | null = null;

  if (flags.out != null && flags.out.length > 0) {
    imageFolder = resolve(flags.out);
  }

  return {
    flags,
    settings,
    timeoutMs,
    progressPath,
    progress,
    startingConversation,
    imageFolder,
  };
}

function refuseConversationWithEarlierWork(run: SeriesRun): void {
  if (run.startingConversation == null) {
    return;
  }

  if (run.progress.conversationId != null) {
    throw new Error(
      "This list already has saved progress. Drop --conversation, or pass --new to start over.",
    );
  }

  if (run.imageFolder != null) {
    throw new Error(
      "--out needs a new conversation, because earlier images would be counted as new.",
    );
  }
}

// Images are counted in the order they were drawn, so another prompt that
// goes first would get the images of the kept answer.
function refuseMovedKeptAnswer(
  series: PromptSeries,
  progress: SeriesProgress,
): void {
  const keptAnswer = progress.answerWaitingForImages;
  const nextPrompt = listRemainingPrompts(series, progress)[0];

  if (keptAnswer != null && nextPrompt?.label != keptAnswer.label) {
    throw new Error(
      `The images of "${keptAnswer.label}" are not saved yet, so it must stay the next prompt in the list. Move it back, or pass --new to start over.`,
    );
  }
}

async function fileConversationInProject(
  run: SeriesRun,
  project: string | null,
): Promise<void> {
  const conversationId = run.progress.conversationId;
  const isFilingNeeded =
    project != null && conversationId != null && run.progress.isFiled == false;

  if (isFilingNeeded) {
    await callBackgroundChrome({
      kind: "desk",
      address: pickChromeAddress(run.settings, "chatgpt"),
      deskWords: ["move-conversation", conversationId, project],
    });
    run.progress.isFiled = true;
    await saveSeriesProgress(run.progressPath, run.progress);
  }
}
