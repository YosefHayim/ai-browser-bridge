// Waits for an image reply: a new large image, then the words that came with it.
// Icons and avatars stay under the size cutoff, so they do not count.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const largeImageSide = 120;

// Both the ChatGPT page and the other chat sites read their replies this way.
export interface ReplyReader {
  getReplies(page: ChromeTab): Promise<string[]>;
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
): Promise<string> {
  await waitForNewLargeImage(page, imagesBefore, timeoutMs);

  const replies = await replyReader.getReplies(page);

  for (const reply of replies) {
    if (previousReplies.includes(reply)) continue;
    if (isStatusReply(reply)) continue;

    return reply;
  }

  // Some sites show the image with no words at all.
  return "image";
}

async function waitForNewLargeImage(
  page: ChromeTab,
  imagesBefore: number,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const imagesNow = await countLargeImages(page);

    const hasNewImage = imagesNow > imagesBefore;

    if (hasNewImage) return;

    await setTimeout(500);
  }

  throw new Error("The page did not show a new image.");
}

function isStatusReply(reply: string): boolean {
  const lowered = reply.trim().toLocaleLowerCase();

  if (lowered == "thinking") return true;
  if (lowered == "searching the web") return true;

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

    if (isInReply == false) continue;

    const isInUserTurn = image.closest(userTurnSelector) != null;

    if (isInUserTurn) continue;

    const imageBounds = image.getBoundingClientRect();
    const isDisplayed = imageBounds.width >= side && imageBounds.height >= side;
    const isPainted = image.naturalWidth >= side && image.naturalHeight >= side;

    if (isDisplayed && isPainted) count += 1;
  }

  return count;
}
