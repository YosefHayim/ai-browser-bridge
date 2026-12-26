// Waits for an image reply: a new large image, then the words that came with it.
// Icons and avatars stay under the size cutoff, so they do not count.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { type ReplyClock, realReplyClock } from "@/common/wait-clock.ts";

const largeImageSide = 120;
const imagePollMilliseconds = 500;
// How often a site that can tell asks whether its answer is over.
const answerCheckMilliseconds = 5_000;
// An answer can be marked over a moment before its image is painted.
const imagePaintGraceMilliseconds = 30_000;
const longestQuotedReply = 300;

// How long an image ask waits when no timeout is given. Drawing an image can
// take many minutes, far longer than a written answer.
export const defaultImageReplyTimeoutMilliseconds = 1_200_000;

// Both the ChatGPT page and the other chat sites read their replies this way.
export interface ReplyReader {
  getReplies(page: ChromeTab): Promise<string[]>;
  // ChatGPT only: whether its saved answer is over, so a reply that refused
  // to draw fails soon instead of at the end of the long image wait.
  isAnswerOver?(page: ChromeTab): Promise<boolean>;
}

export async function countLargeImages(page: ChromeTab): Promise<number> {
  // The cutoff has to travel as an argument. The page function cannot see this file's const.
  return await page.evaluate(countLargeImagesInPage, largeImageSide);
}

export async function waitForImageReply(
  page: ChromeTab,
  replyReader: ReplyReader,
  previousReplies: readonly string[],
  imagesBefore: number,
  timeoutMs: number,
  clock: ReplyClock = realReplyClock,
): Promise<string> {
  const imageWaitEnd = await waitForNewLargeImage(page, replyReader, {
    imagesBefore,
    timeoutMs,
    clock,
  });
  const reply = await findNewReply(page, replyReader, previousReplies);

  if (imageWaitEnd == "answer-without-image") {
    if (reply == null) {
      throw new Error("The reply ended without a new image.");
    }

    throw new Error(
      `The reply ended without a new image. It said: ${reply.slice(0, longestQuotedReply)}`,
    );
  }

  // Some sites show the image with no words at all.
  if (reply == null) {
    return "image";
  }

  return reply;
}

async function findNewReply(
  page: ChromeTab,
  replyReader: ReplyReader,
  previousReplies: readonly string[],
): Promise<string | null> {
  const replies = await replyReader.getReplies(page);

  for (const reply of replies) {
    if (previousReplies.includes(reply)) {
      continue;
    }

    if (isStatusReply(reply)) {
      continue;
    }

    return reply;
  }

  return null;
}

interface LargeImageWait {
  imagesBefore: number;
  timeoutMs: number;
  clock: ReplyClock;
}

type ImageWaitEnd = "new-image" | "answer-without-image";

async function waitForNewLargeImage(
  page: ChromeTab,
  replyReader: ReplyReader,
  imageWait: LargeImageWait,
): Promise<ImageWaitEnd> {
  const clock = imageWait.clock;
  const deadline = clock.now() + imageWait.timeoutMs;
  let nextAnswerCheck = clock.now() + answerCheckMilliseconds;
  let paintDeadline: number | null = null;

  while (clock.now() < deadline) {
    const imagesNow = await countLargeImages(page);
    const hasNewImage = imagesNow > imageWait.imagesBefore;

    if (hasNewImage) {
      return "new-image";
    }

    const isAnswerCheckDue = clock.now() >= nextAnswerCheck;

    if (isAnswerCheckDue) {
      nextAnswerCheck = clock.now() + answerCheckMilliseconds;

      const answerProgress = await getAnswerProgress(replyReader, page);

      // Right after the send, the saved copy can still show the answer before
      // ours as over. Once it shows ours still coming, that grace is dropped.
      if (answerProgress == "coming") {
        paintDeadline = null;
      }

      if (answerProgress == "over" && paintDeadline == null) {
        paintDeadline = clock.now() + imagePaintGraceMilliseconds;
      }
    }

    const isPaintGraceOver =
      paintDeadline != null && clock.now() >= paintDeadline;

    if (isPaintGraceOver) {
      return "answer-without-image";
    }

    await clock.pause(imagePollMilliseconds);
  }

  throw new Error(
    `No new image showed within ${describeWaitTime(imageWait.timeoutMs)}. The site may still be drawing it at ${page.url()}. Do not send the prompt again: check that chat later.`,
  );
}

// unknown: the site cannot tell, or the check failed.
type AnswerProgress = "over" | "coming" | "unknown";

// The answer check only helps the image wait end sooner, so a failed check
// (a network error, a tab that closed) changes nothing and the wait goes on.
async function getAnswerProgress(
  replyReader: ReplyReader,
  page: ChromeTab,
): Promise<AnswerProgress> {
  if (replyReader.isAnswerOver == null) {
    return "unknown";
  }

  try {
    const isAnswerOver = await replyReader.isAnswerOver(page);

    if (isAnswerOver) {
      return "over";
    }

    return "coming";
  } catch {
    return "unknown";
  }
}

function describeWaitTime(timeoutMs: number): string {
  const isUnderMinute = timeoutMs < 60_000;

  if (isUnderMinute) {
    const seconds = Math.ceil(timeoutMs / 1000);

    return describeCount(seconds, "second");
  }

  const minutes = Math.round(timeoutMs / 60_000);

  return describeCount(minutes, "minute");
}

function describeCount(count: number, unitName: string): string {
  if (count == 1) {
    return `1 ${unitName}`;
  }

  return `${count} ${unitName}s`;
}

function isStatusReply(reply: string): boolean {
  const lowered = reply.trim().toLocaleLowerCase();

  if (lowered == "thinking") {
    return true;
  }

  if (lowered == "searching the web") {
    return true;
  }

  return false;
}

function countLargeImagesInPage(side: number): number {
  // Playwright serializes this function into the page, so it stays self-contained.
  // ChatGPT and Arena show generated images outside the reply text: ChatGPT in a
  // gallery after the message, Arena in its transcript list.
  const replyAreaSelector = [
    '[data-message-author-role="assistant"]',
    '[data-content-search-unit-key$=":assistant"]',
    "model-response",
    ".standard-markdown",
    '[data-testid="assistant-message"]',
    'div[id*="-assistant-message-"]',
    ".prose",
    '[data-testid="generated-image-gallery"]',
    'ol[data-perf-target="transcript"]',
  ].join(", ");
  // Arena marks the user's own turns with these classes, the same ones its reply reader skips.
  const userTurnSelector =
    '[data-message-author-role="user"], .self-end, .items-end';
  const images = document.querySelectorAll("img");
  let count = 0;

  // Each image is checked once, so nested reply areas do not count it twice.
  for (const image of images) {
    const isInReply = image.closest(replyAreaSelector) != null;

    if (isInReply == false) {
      continue;
    }

    const isInUserTurn = image.closest(userTurnSelector) != null;

    if (isInUserTurn) {
      continue;
    }

    const imageBounds = image.getBoundingClientRect();
    const isDisplayed = imageBounds.width >= side && imageBounds.height >= side;
    const isPainted = image.naturalWidth >= side && image.naturalHeight >= side;

    if (isDisplayed && isPainted) {
      count += 1;
    }
  }

  return count;
}
