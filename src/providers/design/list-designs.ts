// Reads the designs shown on Claude's Design page.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  isButtonShown,
  requireClaudeSignIn,
} from "@/providers/design/design-page.ts";

const LIST_WAIT_MILLISECONDS = 30_000;
const LIST_SETTLE_MILLISECONDS = 2_000;
const LIST_PAUSE_MILLISECONDS = 250;

export interface ListedDesign {
  id: string;
  title: string;
  url: string;
}

interface DesignLink {
  href: string;
  title: string;
}

export async function listDesigns(page: ChromeTab): Promise<ListedDesign[]> {
  const designLinks = await waitForDesignLinks(page);

  return designLinks.map(describeDesignLink);
}

// The page draws its designs a moment after it opens, and loads more of them
// at the bottom, so keep scrolling until no more appear.
async function waitForDesignLinks(page: ChromeTab): Promise<DesignLink[]> {
  const deadline = Date.now() + LIST_WAIT_MILLISECONDS;
  let designLinks: DesignLink[] = [];
  let lastGrowthTime = Date.now();

  while (Date.now() < deadline) {
    const laterLinks = await page.evaluate(scrollAndGetDesignLinks);

    if (laterLinks.length != designLinks.length) {
      lastGrowthTime = Date.now();
    }

    designLinks = laterLinks;

    const hasStoppedGrowing =
      Date.now() - lastGrowthTime >= LIST_SETTLE_MILLISECONDS;

    if (designLinks.length > 0 && hasStoppedGrowing) {
      return designLinks;
    }

    await requireClaudeSignIn(page);
    await setTimeout(LIST_PAUSE_MILLISECONDS);
  }

  // An empty list is true only on a page that finished opening.
  const isPageOpen = await isButtonShown(page, {
    label: "Design",
    isInDialog: false,
  });

  if (isPageOpen == false) {
    throw new Error("Claude's Design page did not open. Try again.");
  }

  return designLinks;
}

function describeDesignLink(designLink: DesignLink): ListedDesign {
  const url = new URL(designLink.href);
  const oldProjectId = url.searchParams.get("standalone_project");

  if (oldProjectId != null) {
    return {
      id: oldProjectId,
      title: `${designLink.title} (old project: move it to Claude first)`,
      url: designLink.href,
    };
  }

  return {
    id: url.pathname.slice("/artifact/".length),
    title: designLink.title,
    url: `${url.origin}${url.pathname}`,
  };
}

function scrollAndGetDesignLinks(): DesignLink[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  // The sidebar has links too, so take only links to a design or an old project.
  const designLinks: DesignLink[] = [];
  const cards = document.querySelectorAll(
    'main a[aria-label][href^="/artifact/"], main a[aria-label][href*="standalone_project="]',
  );

  const lastCard = cards[cards.length - 1];

  if (lastCard != null) {
    lastCard.scrollIntoView();
  }

  for (const link of cards) {
    if (link instanceof HTMLAnchorElement == false) {
      continue;
    }

    designLinks.push({
      href: link.href,
      title: link.getAttribute("aria-label") ?? "",
    });
  }

  return designLinks;
}
