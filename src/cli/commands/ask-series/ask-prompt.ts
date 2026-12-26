// Asks one prompt of a series in ChatGPT and saves its images.

import { askBackgroundChrome } from "@/background-chrome/send-call.ts";
import type { AskTarget } from "@/chat/ask-chatgpt.ts";
import { parseConversationIdFromUrl } from "@/chat/remembered-conversation.ts";
import { createAskRequest } from "@/cli/commands/ask/request.ts";
import type { readTimeout } from "@/cli/commands/ask/timeout.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import type { ResolvedSettings } from "@/cli/settings.ts";
import { getErrorReason } from "@/common/error-reason.ts";
import type { SeriesAnswer } from "./ask-in-order.ts";
import { getImageCount, saveLabeledImages } from "./images.ts";
import type { SeriesPrompt } from "./load-prompts.ts";
import {
  createProgressFailure,
  type SeriesProgress,
  saveSeriesProgress,
} from "./progress.ts";

// What every prompt of one run shares.
export interface SeriesRun {
  flags: CliOptionValues;
  settings: ResolvedSettings;
  timeoutMs: ReturnType<typeof readTimeout>;
  progressPath: string;
  progress: SeriesProgress;
  startingConversation: string | null;
  imageFolder: string | null;
}

// The answer is saved before its images, so a run that stops between the two
// never sends the same prompt again.
export async function askPrompt(
  run: SeriesRun,
  seriesPrompt: SeriesPrompt,
  promptText: string,
): Promise<SeriesAnswer> {
  let answer = run.progress.answerWaitingForImages;

  if (answer == null) {
    const reply = await sendPrompt(run, seriesPrompt, promptText);

    answer = { label: seriesPrompt.label, reply };
    run.progress.answerWaitingForImages = answer;
    await saveSeriesProgress(run.progressPath, run.progress);
  }

  const files = await saveImages(run, seriesPrompt);

  run.progress.answerWaitingForImages = null;

  return { reply: answer.reply, files };
}

async function sendPrompt(
  run: SeriesRun,
  seriesPrompt: SeriesPrompt,
  promptText: string,
): Promise<string> {
  const target = createSeriesTarget(run.flags, seriesPrompt);
  let conversationId: string | undefined;
  let startNew = false;

  if (run.progress.conversationId != null) {
    conversationId = run.progress.conversationId;
  } else if (run.startingConversation != null) {
    target.query = run.startingConversation;
  } else {
    startNew = true;
  }

  const chromeAnswer = await askBackgroundChrome(
    createAskRequest(
      run.settings,
      promptText,
      run.timeoutMs,
      conversationId,
      target,
      startNew,
    ),
    undefined,
    "chatgpt",
  );

  const conversationUrl = chromeAnswer.reply.conversationUrl;
  const repliedConversationId = parseConversationIdFromUrl(conversationUrl);

  if (repliedConversationId == null) {
    throw new Error("ChatGPT did not open a conversation for this prompt.");
  }

  run.progress.conversationId = repliedConversationId;
  run.progress.conversationUrl = conversationUrl;

  return chromeAnswer.reply.reply;
}

function createSeriesTarget(
  flags: CliOptionValues,
  seriesPrompt: SeriesPrompt,
): AskTarget {
  const target: AskTarget = {};

  if (flags.model != null && flags.model.length > 0) {
    target.model = flags.model;
  }

  if (flags.reasoning != null && flags.reasoning.length > 0) {
    target.reasoning = flags.reasoning;
  }

  const filePaths = seriesPrompt.filePaths;
  const isImagePrompt = getImageCount(flags, seriesPrompt) > 0;
  const hasFilePaths = filePaths != null;

  if (isImagePrompt || hasFilePaths) {
    target.tools = { search: false, image: isImagePrompt, research: false };
  }

  if (target.tools != null && filePaths != null) {
    target.tools.filePaths = filePaths;
  }

  return target;
}

async function saveImages(
  run: SeriesRun,
  seriesPrompt: SeriesPrompt,
): Promise<string[]> {
  const imageCount = getImageCount(run.flags, seriesPrompt);

  if (run.imageFolder == null || imageCount == 0) {
    return [];
  }

  if (run.progress.conversationId == null) {
    throw createProgressFailure();
  }

  try {
    const files = await saveLabeledImages(run.settings, {
      conversationId: run.progress.conversationId,
      folder: run.imageFolder,
      label: seriesPrompt.label,
      firstImageNumber: run.progress.savedImageCount + 1,
      imageCount,
    });

    run.progress.savedImageCount += imageCount;

    return files;
  } catch (error) {
    const reason = getErrorReason(error);

    throw new Error(
      `The answer to "${seriesPrompt.label}" is kept, but its images were not saved. Run it again without --new to save only the images. If ChatGPT drew fewer images, set "images" for this prompt to that number in the list first. Reason: ${reason}`,
      { cause: error },
    );
  }
}
