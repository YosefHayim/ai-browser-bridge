// Opens, reloads and closes the tab that shows Dot's page, and reads its room.

import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ReplyClock } from "@/common/wait-clock.ts";
import { chatgpt } from "@/providers/chatgpt/chatgpt-provider.ts";
import {
  type DotRoom,
  type DotRoomMessage,
  findDotRoom,
  isDotSignedOutError,
  listRoomMessages,
} from "@/providers/chatgpt/dot-room.ts";
import {
  DOT_COMPOSER_SELECTOR,
  getDotPageId,
  isHumanCheckShown,
} from "@/providers/chatgpt/dot-thread.ts";
import { DotLiveWatcher } from "./live-watcher.ts";

const DOT_PAGE_ADDRESS = "https://chatgpt.com/dots/";
// Dot's id as the sidebar gives it: letters, digits, - _ and ~, up to 100.
// Anything else is not put into an address.
const dotPageIdPattern = /^[A-Za-z0-9_~-]{1,100}$/;
const DOT_SIDEBAR_WAIT_MILLISECONDS = 10_000;
const DOT_COMPOSER_WAIT_MILLISECONDS = 20_000;
const DOT_POLL_MILLISECONDS = 1_000;
const largestListRetryCount = 3;
const LIST_RETRY_MILLISECONDS = 5_000;

export const WAIT_POLL_MILLISECONDS = 2_000;
// The page's socket sends frames all the time while it works. Silence this
// long means the socket is dead, and a reload makes the page subscribe again.
export const SILENT_SOCKET_MILLISECONDS = 3 * 60_000;
export const largestReloadCount = 3;

export interface DotSession {
  tab: ChromeTab;
  room: DotRoom;
  pageUrl: string;
  watcher: DotLiveWatcher;
  // Runs the typing and the click while no other call uses the shared tab.
  sendInLane(sendWork: () => Promise<void>): Promise<void>;
}

// Opens Dot in a tab of its own, so the tab the user has open is never moved.
// The socket listener starts before the page opens, or the first live status
// would be missed.
export async function openDotSession(
  browser: AttachedChrome,
  sendInLane: DotSession["sendInLane"],
  clock: ReplyClock,
): Promise<DotSession> {
  const tab = await browser.openSeparatePage(chatgpt.homeUrl);

  try {
    const dotPageId = await waitForDotPageId(tab, clock);
    const room = await findDotRoom(tab, dotPageId);
    const pageUrl = `${DOT_PAGE_ADDRESS}${dotPageId}`;
    const watcher = new DotLiveWatcher(tab, room.roomId, clock);

    watcher.start();

    await tab.goto(pageUrl);

    const isOnDotPage = tab.url().startsWith(DOT_PAGE_ADDRESS);

    if (isOnDotPage == false) {
      watcher.stop();
      throw new Error("ChatGPT did not open Dot's page. Nothing was sent.");
    }

    await waitForDotComposer(tab, clock);

    return { tab, room, pageUrl, watcher, sendInLane };
  } catch (error: unknown) {
    await tab.close();
    throw error;
  }
}

export async function closeDotSession(session: DotSession): Promise<void> {
  session.watcher.stop();

  try {
    await session.tab.close();
  } catch {
    // The tab may be gone already, as when Chrome closed.
  }
}

export async function waitForDotPageId(
  page: ChromeTab,
  clock: ReplyClock,
  waitMilliseconds: number = DOT_SIDEBAR_WAIT_MILLISECONDS,
): Promise<string> {
  const deadline = clock.now() + waitMilliseconds;

  while (clock.now() < deadline) {
    const dotPageId = await page.evaluate(getDotPageId);
    const hasDotPageId = dotPageIdPattern.test(dotPageId);

    if (hasDotPageId) {
      return dotPageId;
    }

    await clock.pause(DOT_POLL_MILLISECONDS);
  }

  await requireNoHumanCheck(page);

  const isSignedIn = await chatgpt.isSignedIn(page);

  if (isSignedIn == false) {
    throw new Error(
      "ChatGPT is not signed in. Sign in once in the bridge Chrome.",
    );
  }

  throw new Error(
    "This ChatGPT account has no Dot. Dot is for Pro accounts and is not offered in the EEA, Switzerland or the UK.",
  );
}

async function waitForDotComposer(
  page: ChromeTab,
  clock: ReplyClock,
): Promise<void> {
  const deadline = clock.now() + DOT_COMPOSER_WAIT_MILLISECONDS;

  while (clock.now() < deadline) {
    const composerCount = await page.count(DOT_COMPOSER_SELECTOR);
    const hasComposer = composerCount > 0;

    if (hasComposer) {
      return;
    }

    await clock.pause(DOT_POLL_MILLISECONDS);
  }

  await requireNoHumanCheck(page);

  throw new Error("Dot's page did not show a message box. Nothing was sent.");
}

// The bridge never tries to pass a human check. The queue stops, and a person
// passes the check in the bridge Chrome.
async function requireNoHumanCheck(page: ChromeTab): Promise<void> {
  const isCheckShown = await page.evaluate(isHumanCheckShown);

  if (isCheckShown) {
    throw new Error(
      "ChatGPT asks for a human check. Pass it in the bridge Chrome, then run bridge dot resume.",
    );
  }
}

export async function reloadDotPage(session: DotSession): Promise<void> {
  session.watcher.restart();
  await session.tab.goto(session.pageUrl);
}

// A read that fails is tried again a few times, because a busy page or a short
// outage must not fail a task that is working. A signed-out page is not retried.
export async function listMessagesWithRetry(
  session: DotSession,
  lookback: { untilMessageId?: string; maxPages: number },
  clock: ReplyClock,
): Promise<DotRoomMessage[]> {
  let attemptNumber = 0;

  while (true) {
    attemptNumber += 1;

    try {
      return await listRoomMessages(session.tab, session.room, lookback);
    } catch (error: unknown) {
      const isSignedOut = isDotSignedOutError(error);
      const hasTriedEnough = attemptNumber >= largestListRetryCount;

      if (isSignedOut || hasTriedEnough) {
        throw error;
      }

      await clock.pause(LIST_RETRY_MILLISECONDS);
    }
  }
}
