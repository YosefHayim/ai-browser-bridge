// Waits until the new clip is ready, or Flow reports that it failed.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { FlowClip } from "./clips.ts";
import { createClipUrl, parseClipId } from "./media-address.ts";

const generationPollMilliseconds = 5_000;
const generationTimeoutMilliseconds = 600_000;
const clipSettleMilliseconds = 10_000;
const clipHoldMilliseconds = 3_000;
const failureConfirmMilliseconds = 25_000;

interface FlowGeneration {
  generating: boolean;
  failed: boolean;
  percent: string;
}

export async function waitForFreshClip(
  page: ChromeTab,
  knownIds: readonly string[],
): Promise<FlowClip> {
  const startedAt = Date.now();
  let failingSince = 0;
  let candidateId = "";
  let candidateSince = 0;
  let isKnown = false;

  while (Date.now() - startedAt <= generationTimeoutMilliseconds) {
    const mediaUrl = await page.evaluate(getTopClipUrl);
    const topId = parseClipId(mediaUrl);

    isKnown = false;

    for (const knownId of knownIds) {
      if (knownId == topId) {
        isKnown = true;
      }
    }

    const isFresh = topId.length > 0 && isKnown == false;

    if (isFresh && topId == candidateId) {
      const held = Date.now() - candidateSince > clipHoldMilliseconds;
      const settled = Date.now() - startedAt > clipSettleMilliseconds;

      if (held && settled) {
        return { id: topId, url: createClipUrl(topId), index: 0 };
      }
    } else if (isFresh) {
      candidateId = topId;
      candidateSince = Date.now();
    } else {
      candidateId = "";
    }

    const generation = await page.evaluate(getGenerationStatus);
    const isPastSettle = Date.now() - startedAt > clipSettleMilliseconds;
    const isFailedAfterSettle =
      generation.failed == true &&
      generation.generating == false &&
      isPastSettle;

    if (isFailedAfterSettle) {
      if (failingSince == 0) {
        failingSince = Date.now();
      }

      const failedTooLong =
        Date.now() - failingSince > failureConfirmMilliseconds;

      if (failedTooLong) {
        throw new Error("Flow reported a failed generation.");
      }
    } else {
      failingSince = 0;
    }

    const timedOut = Date.now() - startedAt > generationTimeoutMilliseconds;

    if (timedOut) {
      break;
    }

    await setTimeout(generationPollMilliseconds);
  }

  throw new Error("Flow: timed out waiting for the clip to finish rendering.");
}

function getTopClipUrl(): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const videos = document.querySelectorAll("video");
  let bestUrl = "";
  let bestTop = 0;
  let bestLeft = 0;
  let found = false;
  let videoUrl = "";
  let top = 0;
  let left = 0;
  let width = 0;

  for (const video of videos) {
    const rect = video.getBoundingClientRect();

    width = rect.width;

    if (width <= 100) {
      continue;
    }

    videoUrl = video.getAttribute("src") ?? "";

    if (videoUrl.length == 0) {
      const mediaFile = video.querySelector("source");

      if (mediaFile != null) {
        videoUrl = mediaFile.getAttribute("src") ?? "";
      }
    }

    top = rect.top;
    left = rect.left;

    const isHigher = found == false || top < bestTop;
    const isFurtherLeft = top == bestTop && left < bestLeft;

    if (isHigher == false && isFurtherLeft == false) {
      continue;
    }

    found = true;
    bestTop = top;
    bestLeft = left;
    bestUrl = videoUrl;
  }

  if (bestUrl.length > 0) {
    return bestUrl;
  }

  for (const image of document.querySelectorAll("img")) {
    const rect = image.getBoundingClientRect();

    width = rect.width;

    if (width <= 100) {
      continue;
    }

    videoUrl = image.getAttribute("src") ?? "";

    if (videoUrl.includes("/asb/") == false) {
      continue;
    }

    top = rect.top;
    left = rect.left;

    const imageIsHigher = found == false || top < bestTop;
    const imageIsFurtherLeft = top == bestTop && left < bestLeft;

    if (imageIsHigher == false && imageIsFurtherLeft == false) {
      continue;
    }

    found = true;
    bestTop = top;
    bestLeft = left;
    bestUrl = videoUrl;
  }

  return bestUrl;
}

function getGenerationStatus(): FlowGeneration {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  let pageCopy = "";

  // Only the words on screen show that a render is busy or failed.
  if (document.body != null) {
    // biome-ignore lint/performance/useDomNodeTextContent: hidden nodes must not count as progress
    pageCopy = document.body.innerText;
  }

  // A progress percent on the page: one or two digits before "%", as a word of its own.
  // Example: "Rendering 12%" -> "12%". "123%" does not count.
  let percent = "";
  let percentSign = pageCopy.indexOf("%");

  while (percentSign >= 0 && percent.length == 0) {
    let digitStart = percentSign;

    while (digitStart > 0 && percentSign - digitStart < 3) {
      const digit = pageCopy[digitStart - 1] ?? "";
      const isDigit = digit >= "0" && digit <= "9";

      if (isDigit == false) {
        break;
      }

      digitStart -= 1;
    }

    const digitCount = percentSign - digitStart;
    const before = pageCopy[digitStart - 1] ?? " ";
    const lowerBefore = before.toLowerCase();
    const isWordBefore =
      (lowerBefore >= "a" && lowerBefore <= "z") ||
      (before >= "0" && before <= "9") ||
      before == "_";
    const isPercent =
      digitCount >= 1 && digitCount <= 2 && isWordBefore == false;

    if (isPercent) {
      percent = pageCopy.slice(digitStart, percentSign + 1);
    }

    percentSign = pageCopy.indexOf("%", percentSign + 1);
  }

  const lowerCopy = pageCopy.toLowerCase();
  // Busy copy while Veo is rendering. Example: "Generating" or "12%".
  const busyPhrases = ["generating", "rendering", "dreaming", "in progress"];
  let generating = percent.length > 0;

  for (const phrase of busyPhrases) {
    if (lowerCopy.includes(phrase)) {
      generating = true;
    }
  }

  // A real failure banner, not a lone Failed label. Example: "generation failed".
  const failurePhrases = [
    "generation failed",
    "failed to generate",
    "couldn't generate",
    "couldn’t generate",
    "couldnt generate",
    "something went wrong",
    "an error occurred",
  ];
  let failed = false;

  for (const phrase of failurePhrases) {
    if (lowerCopy.includes(phrase)) {
      failed = true;
    }
  }

  return {
    generating,
    failed,
    percent,
  };
}
