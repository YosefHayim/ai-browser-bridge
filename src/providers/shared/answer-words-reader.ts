// Reads an answer the way the page shows it: line breaks kept, list items on
// their own lines, and each code block inside a fence with its language.
// The page function that finds the answers stays with each site. It calls the
// reader this file installs in the page, so the reading lives in one place.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

declare global {
  interface Window {
    bridgeReadAnswerWords(answerNode: Element): string;
  }
}

export async function getAnswerWordsFromPage<PageReading>(
  page: ChromeTab,
  getInPage: () => PageReading,
): Promise<PageReading> {
  await page.evaluate(installAnswerWordsReader);

  try {
    return await page.evaluate(getInPage);
  } catch (error) {
    const isReaderMissing =
      error instanceof Error && error.message.includes("bridgeReadAnswerWords");

    if (isReaderMissing == false) {
      throw error;
    }

    // The page reloaded between the install and the read, which drops the reader.
    await page.evaluate(installAnswerWordsReader);

    return await page.evaluate(getInPage);
  }
}

// Drops the extra blank lines and trailing spaces the page leaves in an answer.
// Three or more line breaks in a row become one blank line.
export function tidyAnswerWords(pageWords: string): string {
  const pageLines = pageWords
    .replaceAll("\r\n", "\n")
    .replaceAll(" ", " ")
    .split("\n");
  const tidyLines: string[] = [];
  let blankLineCount = 0;

  for (const pageLine of pageLines) {
    const lineWords = pageLine.trimEnd();
    const isBlankLine = lineWords.length == 0;

    if (isBlankLine) {
      blankLineCount += 1;
    } else {
      blankLineCount = 0;
    }

    const isExtraBlankLine = blankLineCount > 1;

    if (isExtraBlankLine) {
      continue;
    }

    tidyLines.push(lineWords);
  }

  return tidyLines.join("\n").trim();
}

export function installAnswerWordsReader(): void {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  window.bridgeReadAnswerWords = (answerNode: Element): string => {
    // A code block is a pre, or the source node of ChatGPT's newer code widget,
    // which has no pre. A small inline code node in prose is neither.
    const blockSelector = "pre, [data-code-block-source]";
    const codeBlocks: Element[] = [];
    const markers: Text[] = [];
    const blockWords: string[] = [];
    let shownWords = "";

    // A marker just before each code block shows where that block starts in
    // the shown text, in page order, so prose that repeats the code is never
    // taken for it. The markers come out again before anything else runs.
    try {
      for (const preNode of answerNode.querySelectorAll(blockSelector)) {
        if (preNode.parentElement?.closest(blockSelector) != null) {
          continue;
        }

        // Private-use characters that no answer holds, around the block number.
        const marker = document.createTextNode(
          `\uE000${codeBlocks.length}\uE001`,
        );

        preNode.before(marker);
        codeBlocks.push(preNode);
        markers.push(marker);
      }

      // biome-ignore lint/performance/useDomNodeTextContent: the rendered text keeps the line breaks
      shownWords = (answerNode as HTMLElement).innerText ?? "";
    } finally {
      for (const marker of markers) {
        marker.remove();
      }
    }

    let wordsOfBlock = "";

    for (const codeBlock of codeBlocks) {
      // The line breaks after the last code line are not part of the code.
      // biome-ignore lint/performance/useDomNodeTextContent: the rendered text keeps the line breaks
      wordsOfBlock = (codeBlock as HTMLElement).innerText ?? "";

      while (wordsOfBlock.endsWith("\n")) {
        wordsOfBlock = wordsOfBlock.slice(0, -1);
      }

      blockWords.push(wordsOfBlock);
    }

    let previousEnd = 0;
    let markerWords = "";
    let codeWords = "";
    let markerStart = 0;
    let codeStart = 0;
    let blockStart = 0;
    let language = "";
    let fenceWords = "";
    let lineEnd = 0;
    let lineStart = 0;
    let lineWords = "";
    let isChromeLine = false;
    let wrapper: Element = answerNode;

    for (const [blockNumber, codeBlock] of codeBlocks.entries()) {
      markerWords = markers[blockNumber]?.data ?? "";
      markerStart = shownWords.indexOf(markerWords);

      if (markerWords.length == 0 || markerStart == -1) {
        continue;
      }

      codeWords = blockWords[blockNumber] ?? "";

      // The code is the first text after its marker. Only white space may lie between.
      codeStart = shownWords.indexOf(codeWords, markerStart);

      const gapWords = shownWords.slice(
        markerStart + markerWords.length,
        codeStart,
      );
      const isCodeAtMarker = codeStart != -1 && gapWords.trim().length == 0;

      if (codeWords.length == 0 || isCodeAtMarker == false) {
        continue;
      }

      // The marker and the gap go; the code stays where the marker was.
      shownWords =
        shownWords.slice(0, markerStart) + shownWords.slice(codeStart);
      codeStart = markerStart;
      blockStart = codeStart;
      language = "";

      // The code's own class names its language, as in language-json.
      // Matches language- or lang- and captures the name that follows.
      const classNames = `${codeBlock.querySelector("code")?.getAttribute("class") ?? ""} ${codeBlock.getAttribute("class") ?? ""}`;
      const languageClass =
        /(?:^|\s)(?:language|lang)-([A-Za-z][\w+#.-]*)/.exec(classNames);

      if (languageClass != null) {
        language = languageClass[1] ?? "";
      }

      // The block's own wrapper is the widest parent that holds this one code
      // block and no prose. Its other nodes are the block's language label and
      // buttons such as "Copy". Nothing else in the answer is code block chrome.
      wrapper = codeBlock;

      while (wrapper.parentElement != null) {
        const parent: Element = wrapper.parentElement;

        if (parent == answerNode) {
          break;
        }

        if (parent.querySelectorAll(blockSelector).length != 1) {
          break;
        }

        if (parent.querySelector("p, li, h1, h2, h3, h4, h5, h6, blockquote")) {
          break;
        }

        wrapper = parent;
      }

      const chromeLines: string[] = [];
      // A button's words, in any page language, are never the code's language.
      const buttonLines: string[] = [];

      for (const chromeNode of wrapper.querySelectorAll("div, span, button")) {
        if (chromeNode.closest(blockSelector)) {
          continue;
        }

        if (chromeNode.querySelector(blockSelector)) {
          continue;
        }

        // biome-ignore lint/performance/useDomNodeTextContent: the rendered text keeps the line breaks
        const shownChromeWords = (chromeNode as HTMLElement).innerText ?? "";
        const chromeWords = shownChromeWords.trim();

        chromeLines.push(chromeWords);

        const isInsideButton =
          chromeNode.closest('button, [role="button"]') != null;

        if (isInsideButton) {
          buttonLines.push(chromeWords);
        }
      }

      // The lines right above the code belong to the block when they are that
      // wrapper's chrome. A line of the answer's own paragraph does not.
      for (let lineStep = 0; lineStep < 3; lineStep += 1) {
        lineEnd = blockStart - 1;

        if (lineEnd < previousEnd) {
          break;
        }

        if (shownWords.charAt(lineEnd) != "\n") {
          break;
        }

        lineStart = shownWords.lastIndexOf("\n", lineEnd - 1) + 1;

        if (lineStart < previousEnd) {
          break;
        }

        lineWords = shownWords.slice(lineStart, lineEnd).trim();
        isChromeLine =
          lineWords.length > 0 &&
          lineWords.length <= 30 &&
          chromeLines.includes(lineWords);

        if (isChromeLine == false) {
          break;
        }

        blockStart = lineStart;

        // A language is one word such as "json" or "c++". These words name a button.
        // Matches one word that starts with a letter and may hold + # . - after it.
        const isLanguageWord = /^[A-Za-z][\w+#.-]*$/.test(lineWords);
        // Matches a whole line that is only the name of a code block button.
        const isButtonWord = /^(copy|copied|edit|run|download|preview)$/i.test(
          lineWords,
        );
        // ChatGPT labels a block with no language "Code".
        const isGenericLabel = lineWords.toLowerCase() == "code";
        const isButtonLine = buttonLines.includes(lineWords);
        const isLabelLanguage =
          isLanguageWord &&
          isButtonWord == false &&
          isButtonLine == false &&
          isGenericLabel == false &&
          language.length == 0;

        if (isLabelLanguage) {
          language = lineWords;
        }
      }

      fenceWords = `\`\`\`${language.toLowerCase()}\n${codeWords}\n\`\`\``;

      const isMidLine =
        blockStart > 0 && shownWords.charAt(blockStart - 1) != "\n";

      if (isMidLine) {
        fenceWords = `\n${fenceWords}`;
      }

      shownWords =
        shownWords.slice(0, blockStart) +
        fenceWords +
        shownWords.slice(codeStart + codeWords.length);
      previousEnd = blockStart + fenceWords.length;
    }

    // A block that could not be fenced leaves no marker behind.
    for (const marker of markers) {
      shownWords = shownWords.replace(marker.data, "");
    }

    return shownWords.trim();
  };
}
