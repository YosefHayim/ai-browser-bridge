// Reads whether the open ChatGPT page is still replying.
// The three facts match the inspect command: streaming, images still loading, and a limit notice.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export interface LivePageStatus {
  streaming: boolean;
  imagesInProgress: number;
  limitNotice: string | null;
}

interface LivePageSnapshot {
  streaming: boolean;
  imagesInProgress: number;
  assistantLine: string;
  noticeLines: string[];
}

export async function getLivePageStatus(
  page: ChromeTab,
): Promise<LivePageStatus> {
  const snapshot = await page.evaluate(getLivePageSnapshot);
  const liveSnapshot = pickLivePageSnapshot(snapshot);
  const noticeLines = [liveSnapshot.assistantLine, ...liveSnapshot.noticeLines];

  return {
    streaming: liveSnapshot.streaming,
    imagesInProgress: liveSnapshot.imagesInProgress,
    limitNotice: pickLimitNotice(noticeLines),
  };
}

function pickLivePageSnapshot(snapshot: unknown): LivePageSnapshot {
  if (snapshot == "missing" || snapshot == null) {
    throw new Error("Could not read this ChatGPT page.");
  }

  if (typeof snapshot != "object" || Array.isArray(snapshot)) {
    throw new Error("Could not read this ChatGPT page.");
  }

  const streaming = Reflect.get(snapshot, "streaming");
  const imagesInProgress = Reflect.get(snapshot, "imagesInProgress");
  const assistantLine = Reflect.get(snapshot, "assistantLine");
  const noticeLines = Reflect.get(snapshot, "noticeLines");
  const isStreamingKnown = typeof streaming == "boolean";
  const isImageCountKnown = typeof imagesInProgress == "number";
  const isAssistantLineKnown = typeof assistantLine == "string";
  const areNoticeLinesKnown = Array.isArray(noticeLines);

  if (
    isStreamingKnown == false ||
    isImageCountKnown == false ||
    isAssistantLineKnown == false ||
    areNoticeLinesKnown == false
  ) {
    throw new Error("Could not read this ChatGPT page.");
  }

  const lines: string[] = [];

  for (const noticeLine of noticeLines) {
    if (typeof noticeLine != "string") continue;

    lines.push(noticeLine);
  }

  return {
    streaming,
    imagesInProgress,
    assistantLine,
    noticeLines: lines,
  };
}

function pickLimitNotice(lines: readonly string[]): string | null {
  for (const line of lines) {
    const limitHit =
      // "You've hit the image generation limit" gives "You've hit".
      /image (?:generation )?(?:limit|cap)|reached your|rate limit|try again (?:later|in)|come back|upgrade to|you'?ve hit|too many requests|unavailable right now|can'?t create images/i.exec(
        line,
      );

    if (limitHit == null) continue;

    const notice = limitHit[0];

    if (notice == null || notice.length == 0) continue;

    return notice;
  }

  return null;
}

function getLivePageSnapshot(): LivePageSnapshot | "missing" {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const pageElement = document.body;

  if (pageElement == null) return "missing";

  const stopButton = document.querySelector(
    [
      'button[aria-label="Stop generating"]',
      'button[aria-label="Stop streaming"]',
      'button[aria-label*="Stop" i]',
      'button[data-testid="stop-button"]',
    ].join(", "),
  );
  const strip = document.querySelector(
    '[role="group"][aria-label="Generated images"]',
  );
  var imageNodes: Element[] = [];

  if (strip != null) {
    imageNodes = Array.from(strip.querySelectorAll("img"));
  } else {
    imageNodes = Array.from(
      document.querySelectorAll(
        'img[src*="/backend-api/estuary/content"], img[alt^="Generated image" i]',
      ),
    );
  }

  var imagesInProgress = 0;

  for (const imageNode of imageNodes) {
    const isLoaded =
      imageNode instanceof HTMLImageElement &&
      imageNode.complete &&
      imageNode.naturalWidth > 0;

    if (isLoaded) continue;

    imagesInProgress += 1;
  }

  const assistantNodes = document.querySelectorAll(
    '[data-message-author-role="assistant"], [data-markdown-text-style="assistant-message"]',
  );
  const lastAssistant = assistantNodes.item(assistantNodes.length - 1);
  var assistantLine = "";

  if (lastAssistant != null) {
    const spacedAssistant = lastAssistant.textContent ?? "";

    // "You've hit\n  the limit" becomes "You've hit the limit".
    assistantLine = spacedAssistant.replace(/\s+/g, " ").trim().slice(0, 600);
  }

  const pageLines = (pageElement.textContent ?? "").split("\n");
  const noticeLines: string[] = [];
  var line = "";

  for (const pageLine of pageLines) {
    line = pageLine.trim();

    if (line.length == 0) continue;
    if (line.length >= 200) continue;

    noticeLines.push(line);
  }

  return {
    streaming: stopButton != null,
    imagesInProgress,
    assistantLine,
    noticeLines: noticeLines.slice(-40),
  };
}
