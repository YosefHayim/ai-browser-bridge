// Builds a quiet Chrome tab for tests that check one click or one request.
// A test replaces the method it cares about and leaves the rest idle.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export function createIdleTab(
  replacements: Partial<ChromeTab> = {},
): ChromeTab {
  const tab: ChromeTab = {
    url() {
      return "https://chatgpt.com/";
    },
    async goto() {},
    async count() {
      return 0;
    },
    async fill() {
      return false;
    },
    async clickFirst() {
      return false;
    },
    async pressEnter() {},
    async pressEscape() {},
    async clickLabel() {
      return false;
    },
    async clickText() {
      return false;
    },
    async hover() {
      return false;
    },
    async setInputFiles() {
      return false;
    },
    async evaluate() {
      return undefined as never;
    },
    async close() {},
  };

  if (replacements.url != null) {
    tab.url = replacements.url;
  }

  if (replacements.goto != null) {
    tab.goto = replacements.goto;
  }

  if (replacements.count != null) {
    tab.count = replacements.count;
  }

  if (replacements.fill != null) {
    tab.fill = replacements.fill;
  }

  if (replacements.clickFirst != null) {
    tab.clickFirst = replacements.clickFirst;
  }

  if (replacements.pressEnter != null) {
    tab.pressEnter = replacements.pressEnter;
  }

  if (replacements.pressEscape != null) {
    tab.pressEscape = replacements.pressEscape;
  }

  if (replacements.clickLabel != null) {
    tab.clickLabel = replacements.clickLabel;
  }

  if (replacements.clickText != null) {
    tab.clickText = replacements.clickText;
  }

  if (replacements.hover != null) {
    tab.hover = replacements.hover;
  }

  if (replacements.setInputFiles != null) {
    tab.setInputFiles = replacements.setInputFiles;
  }

  if (replacements.bringToFront != null) {
    tab.bringToFront = replacements.bringToFront;
  }

  if (replacements.onWebSocketFrame != null) {
    tab.onWebSocketFrame = replacements.onWebSocketFrame;
  }

  if (replacements.saveDownload != null) {
    tab.saveDownload = replacements.saveDownload;
  }

  if (replacements.evaluate != null) {
    tab.evaluate = replacements.evaluate;
  }

  if (replacements.close != null) {
    tab.close = replacements.close;
  }

  return tab;
}

// Plays back what the page shows: each read returns the next frame, then repeats
// the last one. Each counted navigation first fails one read, as a reload does.
// The page shows no failed reply and no Stop button, so those checks use no
// frame.
export function createPageFramesTab(
  pageFrames: string[][],
  navigationCount = 0,
): ChromeTab {
  let frameIndex = 0;
  let remainingNavigation = navigationCount;

  return createIdleTab({
    async evaluate(browserFunction) {
      const isReaderInstall =
        browserFunction.name == "installAnswerWordsReader";

      if (isReaderInstall) {
        return undefined as never;
      }

      const isFailedReplyCheck =
        browserFunction.name == "getFailedReplyBanner" ||
        browserFunction.name == "markShownAlerts";

      if (isFailedReplyCheck) {
        return null as never;
      }

      const isStopButtonCheck = browserFunction.name == "getLivePageSnapshot";

      if (isStopButtonCheck) {
        return {
          streaming: false,
          imagesInProgress: 0,
          assistantLine: "",
          noticeLines: [],
        } as never;
      }

      const isNavigating = remainingNavigation > 0;

      if (isNavigating) {
        remainingNavigation -= 1;

        throw new Error(
          "page.evaluate: Execution context was destroyed, most likely because of a navigation",
        );
      }

      const lastFrameIndex = pageFrames.length - 1;
      const pageFrame = pageFrames[Math.min(frameIndex, lastFrameIndex)];

      frameIndex += 1;

      return (pageFrame ?? []) as never;
    },
  });
}

// Plays back an answer that pauses for 3 seconds in the middle. The site's Stop
// button shows during the pause, and is gone once the whole answer is there.
export function createPausingAnswerTab(stopSelector: string): ChromeTab {
  const answerEnd = Date.now() + 3_000;

  return createIdleTab({
    async evaluate(browserFunction, argument) {
      const isWriting = Date.now() < answerEnd;

      if (browserFunction.name == "countVisibleStopButtons") {
        const isStopAsked =
          Array.isArray(argument) && argument.includes(stopSelector);

        if (isWriting && isStopAsked) {
          return 1 as never;
        }

        return 0 as never;
      }

      if (browserFunction.name == "getArenaFailure") {
        return null as never;
      }

      if (isWriting) {
        return ["Part one."] as never;
      }

      return ["Part one. Part two."] as never;
    },
  });
}
