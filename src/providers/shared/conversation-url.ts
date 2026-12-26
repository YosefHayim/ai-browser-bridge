// Reads a conversation id from a page address and opens that address once.
// parsePathSegment("https://grok.com/c/kept?x=1", "/c/") gives "kept".

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export function parsePathSegment(
  pageAddress: string,
  marker: string,
): string | undefined {
  const markerIndex = pageAddress.indexOf(marker);

  const isMarkerMissing = markerIndex < 0;

  if (isMarkerMissing) {
    return undefined;
  }

  const start = markerIndex + marker.length;
  let end = start;

  while (end < pageAddress.length) {
    const character = pageAddress[end];

    if (character == "/" || character == "?" || character == "#") {
      break;
    }

    end += 1;
  }

  if (end == start) {
    return undefined;
  }

  return decodeURIComponent(pageAddress.slice(start, end));
}

export async function openChatAddress(
  page: ChromeTab,
  address: string,
): Promise<void> {
  const isAlreadyOpen = page.url() == address;

  if (isAlreadyOpen) {
    return;
  }

  const hasQuery = page.url().startsWith(`${address}?`);

  if (hasQuery) {
    return;
  }

  if (page.url().startsWith(`${address}#`)) {
    return;
  }

  await page.goto(address);
}
