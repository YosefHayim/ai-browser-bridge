// Walks the unfinished prompts of a series in list order.

import type { PromptSeries, SeriesPrompt } from "./load-prompts.ts";
import { listRemainingPrompts, type SeriesProgress } from "./progress.ts";

export interface SeriesAnswer {
  reply: string;
  files: readonly string[];
}

// Asks each prompt that is not finished yet, in list order, and saves progress
// after each one. The first failure stops the run and keeps what finished.
export async function askSeriesInOrder(
  series: PromptSeries,
  progress: SeriesProgress,
  askPrompt: (
    seriesPrompt: SeriesPrompt,
    promptText: string,
  ) => Promise<SeriesAnswer>,
  saveProgress: () => Promise<void>,
): Promise<void> {
  for (const seriesPrompt of listRemainingPrompts(series, progress)) {
    let promptText = seriesPrompt.prompt;
    const isFirstPrompt = progress.finished.length == 0;

    if (isFirstPrompt && series.intro != null) {
      promptText = `${series.intro}\n\n${seriesPrompt.prompt}`;
    }

    try {
      const answer = await askPrompt(seriesPrompt, promptText);

      progress.finished.push({
        label: seriesPrompt.label,
        reply: answer.reply,
        files: answer.files,
      });
    } finally {
      await saveProgress();
    }
  }
}
