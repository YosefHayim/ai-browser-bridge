// Saves a design as a file through the page's own Share → Export menu.

import { mkdir } from "node:fs/promises";
import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { DesignExport } from "@/providers/design/action.ts";
import {
  openDesign,
  pressButton,
  pressShare,
  waitAndPressButton,
} from "@/providers/design/design-page.ts";

const PAGE_CHOICE_WAIT_MILLISECONDS = 5_000;
const PAGE_CHOICE_PAUSE_MILLISECONDS = 250;

export async function exportDesign(
  page: ChromeTab,
  { designId, format, directory }: DesignExport,
): Promise<string> {
  const saveDownload = page.saveDownload;

  if (saveDownload == null) {
    throw new Error("This Chrome connection cannot save a download.");
  }

  await openDesign(page, designId);
  await pressShare(page);
  await pressExportButton(page, "Export");

  if (format == "zip") {
    await pressExportButton(page, "More formats");
  }

  await mkdir(directory, { recursive: true });

  return await saveDownload.call(page, directory, async function startExport() {
    await pressExportButton(page, format.toUpperCase());

    if (format == "pdf" || format == "png") {
      await chooseAllPages(page);
    }
  });
}

// A design with several pages asks which ones to save. A design with one page
// starts the download at once, so this waits only a moment for the question.
async function chooseAllPages(page: ChromeTab): Promise<void> {
  const deadline = Date.now() + PAGE_CHOICE_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    const isChosen = await pressButton(page, {
      label: "All pages",
      isInDialog: true,
    });

    if (isChosen) {
      return;
    }

    await setTimeout(PAGE_CHOICE_PAUSE_MILLISECONDS);
  }
}

async function pressExportButton(
  page: ChromeTab,
  label: string,
): Promise<void> {
  const isPressed = await waitAndPressButton(page, { label, isInDialog: true });

  if (isPressed == false) {
    throw new Error(
      `Claude does not offer "${label}" for this design. An empty design cannot be saved.`,
    );
  }
}
