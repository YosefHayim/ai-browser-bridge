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

    if (isReaderMissing == false) throw error;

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

    if (isExtraBlankLine) continue;

    tidyLines.push(lineWords);
  }

  return tidyLines.join("\n").trim();
}

export function installAnswerWordsReader(): void {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  window.bridgeReadAnswerWords = (answerNode: Element): string => {
    // biome-ignore lint/performance/useDomNodeTextContent: the rendered text keeps the line breaks
    var shownWords = (answerNode as HTMLElement).innerText ?? "";
    const codeBlocks = answerNode.querySelectorAll("pre");
    const chromeNodes = answerNode.querySelectorAll("div, span, button");
    var searchFrom = 0;
    var codeWords = "";
    var codeStart = 0;
    var blockStart = 0;
    var language = "";
    var fenceWords = "";
    var lineEnd = 0;
    var lineStart = 0;
    var lineWords = "";
    var isChromeLine = false;

    for (const codeBlock of codeBlocks) {
      // The line breaks after the last code line are not part of the code.
      // biome-ignore lint/performance/useDomNodeTextContent: the rendered text keeps the line breaks
      codeWords = (codeBlock as HTMLElement).innerText ?? "";

      while (codeWords.endsWith("\n")) codeWords = codeWords.slice(0, -1);

      if (codeWords.length == 0) continue;

      codeStart = shownWords.indexOf(codeWords, searchFrom);

      if (codeStart == -1) continue;

      blockStart = codeStart;
      language = "";

      // The lines right above the code belong to the block: its language label
      // and buttons such as "Copy". A line of the answer's own paragraph does not.
      for (let lineStep = 0; lineStep < 3; lineStep += 1) {
        lineEnd = blockStart - 1;

        if (lineEnd < searchFrom) break;
        if (shownWords.charAt(lineEnd) != "\n") break;

        lineStart = shownWords.lastIndexOf("\n", lineEnd - 1) + 1;

        if (lineStart < searchFrom) break;

        lineWords = shownWords.slice(lineStart, lineEnd).trim();
        isChromeLine = false;

        if (lineWords.length > 0 && lineWords.length <= 30) {
          for (const chromeNode of chromeNodes) {
            if (chromeNode.closest("pre, p, li, h1, h2, h3, h4, h5, h6")) {
              continue;
            }

            if (
              chromeNode.querySelector("pre, p, li, h1, h2, h3, h4, h5, h6")
            ) {
              continue;
            }

            // biome-ignore lint/performance/useDomNodeTextContent: the rendered text keeps the line breaks
            const chromeWords = (chromeNode as HTMLElement).innerText ?? "";

            if (chromeWords.trim() != lineWords) continue;

            isChromeLine = true;
            break;
          }
        }

        if (isChromeLine == false) break;

        blockStart = lineStart;

        // A language is one word such as "json" or "c++". These words name a button.
        // Matches one word that starts with a letter and may hold + # . - after it.
        const isLanguageWord = /^[A-Za-z][\w+#.-]*$/.test(lineWords);
        // Matches a whole line that is only the name of a code block button.
        const isButtonWord = /^(copy|copied|edit|run|download|preview)$/i.test(
          lineWords,
        );

        if (isLanguageWord && isButtonWord == false) language = lineWords;
      }

      fenceWords = `\`\`\`${language.toLowerCase()}\n${codeWords}\n\`\`\``;

      const isMidLine =
        blockStart > 0 && shownWords.charAt(blockStart - 1) != "\n";

      if (isMidLine) fenceWords = `\n${fenceWords}`;

      shownWords =
        shownWords.slice(0, blockStart) +
        fenceWords +
        shownWords.slice(codeStart + codeWords.length);
      searchFrom = blockStart + fenceWords.length;
    }

    return shownWords.trim();
  };
}
