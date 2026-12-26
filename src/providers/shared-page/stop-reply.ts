// Stop the reply that a chat page is still writing.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export async function stopOpenReply(
  page: ChromeTab,
  stopSelectors: readonly string[],
  label: string,
): Promise<void> {
  const stopped = await page.clickFirst(stopSelectors);

  if (stopped == false) {
    throw new Error(`Could not stop this ${label} reply.`);
  }
}
