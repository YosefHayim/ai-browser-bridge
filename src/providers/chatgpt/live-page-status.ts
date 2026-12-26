// Reads whether the open ChatGPT page is still replying.
// `bridge status page` prints four facts: streaming, images still loading, a limit notice,
// and the message of a failed reply.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { getFailedReply } from "./failed-reply.ts";

export interface LivePageStatus {
  streaming: boolean;
  imagesInProgress: number;
  limitNotice: string | null;
  failedReply: string | null;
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
  const liveSnapshot = parseLivePageSnapshot(snapshot);
  const noticeLines = [liveSnapshot.assistantLine, ...liveSnapshot.noticeLines];
  const failedReply = await getFailedReply(page, false);
  let failedReplyMessage: string | null = null;

  if (failedReply != null) {
    failedReplyMessage = failedReply.message;
  }

  return {
    streaming: liveSnapshot.streaming,
    imagesInProgress: liveSnapshot.imagesInProgress,
    limitNotice: findLimitNotice(noticeLines),
    failedReply: failedReplyMessage,
  };
}

function parseLivePageSnapshot(snapshot: unknown): LivePageSnapshot {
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
    if (typeof noticeLine != "string") {
      continue;
    }

    lines.push(noticeLine);
  }

  return {
    streaming,
    imagesInProgress,
    assistantLine,
    noticeLines: lines,
  };
}

function findLimitNotice(lines: readonly string[]): string | null {
  // Words ChatGPT shows when a limit stops the ask.
  const limitPhrases = [
    "image generation limit",
    "image generation cap",
    "image limit",
    "image cap",
    "reached your",
    "rate limit",
    "try again later",
    "try again in",
    "come back",
    "upgrade to",
    "you've hit",
    "youve hit",
    "too many requests",
    "unavailable right now",
    "can't create images",
    "cant create images",
  ];

  for (const line of lines) {
    const lowerLine = line.toLowerCase();
    // "You've hit the image generation limit" gives "You've hit": the phrase that starts first wins.
    let noticeStart = -1;
    let noticeLength = 0;

    for (const phrase of limitPhrases) {
      const phraseStart = lowerLine.indexOf(phrase);
      const isFound = phraseStart >= 0;
      const isEarlier = noticeStart < 0 || phraseStart < noticeStart;

      if (isFound && isEarlier) {
        noticeStart = phraseStart;
        noticeLength = phrase.length;
      }
    }

    const hasNotice = noticeStart >= 0;

    if (hasNotice) {
      return line.slice(noticeStart, noticeStart + noticeLength);
    }
  }

  return null;
}

function getLivePageSnapshot(): LivePageSnapshot | "missing" {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const pageElement = document.body;

  if (pageElement == null) {
    return "missing";
  }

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
  let imageNodes: Element[] = [];

  if (strip != null) {
    imageNodes = Array.from(strip.querySelectorAll("img"));
  } else {
    imageNodes = Array.from(
      document.querySelectorAll(
        'img[src*="/backend-api/estuary/content"], img[alt^="Generated image" i]',
      ),
    );
  }

  let imagesInProgress = 0;

  for (const imageNode of imageNodes) {
    const isLoaded =
      imageNode instanceof HTMLImageElement &&
      imageNode.complete &&
      imageNode.naturalWidth > 0;

    if (isLoaded) {
      continue;
    }

    imagesInProgress += 1;
  }

  const assistantNodes = document.querySelectorAll(
    '[data-message-author-role="assistant"], [data-markdown-text-style="assistant-message"]',
  );
  const lastAssistant = assistantNodes.item(assistantNodes.length - 1);
  let assistantLine = "";

  if (lastAssistant != null) {
    const spacedAssistant = lastAssistant.textContent ?? "";
    let wasPreviousSpace = false;

    // "You've hit\n  the limit" becomes "You've hit the limit".
    for (const character of spacedAssistant) {
      const isSpace = character.trim().length == 0;

      if (isSpace) {
        wasPreviousSpace = true;
        continue;
      }

      if (wasPreviousSpace && assistantLine.length > 0) {
        assistantLine += " ";
      }

      wasPreviousSpace = false;
      assistantLine += character;
    }

    assistantLine = assistantLine.slice(0, 600);
  }

  const pageLines = (pageElement.textContent ?? "").split("\n");
  const noticeLines: string[] = [];
  let line = "";

  for (const pageLine of pageLines) {
    line = pageLine.trim();

    if (line.length == 0) {
      continue;
    }

    if (line.length >= 200) {
      continue;
    }

    noticeLines.push(line);
  }

  return {
    streaming: stopButton != null,
    imagesInProgress,
    assistantLine,
    noticeLines: noticeLines.slice(-40),
  };
}
