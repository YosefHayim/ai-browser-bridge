// Finds the words with which a chat site asks a person to confirm they are
// human. After many prompts DeepSeek and Arena ask this instead of answering.
// The bridge never tries to pass the check.

// Playwright serializes this function into the page, where tsx's __name helper is unavailable.
// Keep every helper inline so no nested named function is rewritten during bundling.
export function getHumanCheckWords(): string | null {
  const humanCheckPhrases = [
    // DeepSeek
    "Please verify you're human",
    // Arena
    "Please complete this quick security check",
  ];
  // A page that has only begun to load has no body yet.
  // biome-ignore lint/performance/useDomNodeTextContent: only the words a person can see count
  const pageWords = document.body?.innerText ?? "";

  for (const phrase of humanCheckPhrases) {
    if (pageWords.includes(phrase)) {
      return phrase;
    }
  }

  return null;
}
