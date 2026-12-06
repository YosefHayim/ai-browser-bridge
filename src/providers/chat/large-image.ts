// Waits until the page shows a new large image.
// Icons and avatars stay under the size cutoff, so they do not count.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const largeImageSide = 120;

export async function countLargeImages(page: ChromeTab): Promise<number> {
  // The cutoff has to travel as an argument. The page function cannot see this file's const.
  return await page.evaluate(countLargeImagesInPage, largeImageSide);
}

export async function waitForNewLargeImage(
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

function countLargeImagesInPage(side: number): number {
  const images = document.querySelectorAll("img");
  var count = 0;

  for (const image of images) {
    const imageBounds = image.getBoundingClientRect();

    const isLargeEnough =
      imageBounds.width >= side && imageBounds.height >= side;

    if (isLargeEnough) count += 1;
  }

  return count;
}
