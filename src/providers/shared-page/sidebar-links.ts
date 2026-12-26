// Chat links in the sidebar and in the site's search box: wait for them and read them.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

export interface SidebarLink {
  href: string;
  title: string;
}

// The site search answers as you type. Its list settles within this wait.
const SEARCH_BOX_WAIT_MILLISECONDS = 3_000;
const SEARCH_SETTLE_WAIT_MILLISECONDS = 5_000;
const SEARCH_SETTLE_PAUSE_MILLISECONDS = 400;
// A page that just opened draws its sidebar a moment after it loads.
const SIDEBAR_WAIT_MILLISECONDS = 6_000;

export async function waitForSearchBox(
  page: ChromeTab,
  searchBoxSelector: string,
): Promise<void> {
  // The search box opens a moment after the click.
  const deadline = Date.now() + SEARCH_BOX_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    const searchBoxCount = await page.count(searchBoxSelector);
    const isSearchBoxShown = searchBoxCount > 0;

    if (isSearchBoxShown) {
      return;
    }

    await setTimeout(SEARCH_SETTLE_PAUSE_MILLISECONDS);
  }
}

// Reading the sidebar right after the page opens finds no chats, so wait for the
// first chat link, then until the list stops growing.
export async function waitForSidebarLinks(
  page: ChromeTab,
  sidebarSelector: string,
): Promise<SidebarLink[]> {
  const deadline = Date.now() + SIDEBAR_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    const chatLinkCount = await page.count(sidebarSelector);
    const isSidebarDrawn = chatLinkCount > 0;

    if (isSidebarDrawn) {
      break;
    }

    await setTimeout(SEARCH_SETTLE_PAUSE_MILLISECONDS);
  }

  let links = await page.evaluate(getSidebarLinks, sidebarSelector);

  while (Date.now() < deadline) {
    await setTimeout(SEARCH_SETTLE_PAUSE_MILLISECONDS);

    const nextLinks = await page.evaluate(getSidebarLinks, sidebarSelector);
    const isSettled = nextLinks.length == links.length;

    links = nextLinks;

    if (isSettled) {
      break;
    }
  }

  return links;
}

export async function waitForSettledLinks(
  page: ChromeTab,
  getFoundLinks: () => SidebarLink[],
): Promise<SidebarLink[]> {
  const deadline = Date.now() + SEARCH_SETTLE_WAIT_MILLISECONDS;
  let foundLinks = await page.evaluate(getFoundLinks);

  while (Date.now() < deadline) {
    await setTimeout(SEARCH_SETTLE_PAUSE_MILLISECONDS);

    const nextLinks = await page.evaluate(getFoundLinks);
    const previousAddresses = foundLinks
      .map(function pickLinkAddress(link) {
        return link.href;
      })
      .join(" ");
    const nextAddresses = nextLinks
      .map(function pickLinkAddress(link) {
        return link.href;
      })
      .join(" ");
    const isSettled = previousAddresses == nextAddresses;

    foundLinks = nextLinks;

    if (isSettled) {
      break;
    }
  }

  return foundLinks;
}

export function getSidebarLinks(sidebarSelector: string): SidebarLink[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const links: SidebarLink[] = [];
  const chatLinks = document.querySelectorAll(sidebarSelector);

  for (const chatLink of chatLinks) {
    const href = chatLink.getAttribute("href") ?? "";
    const title = chatLink.textContent ?? "";
    const isHrefBlank = href.length == 0;

    if (isHrefBlank) {
      continue;
    }

    links.push({ href, title });
  }

  return links;
}
