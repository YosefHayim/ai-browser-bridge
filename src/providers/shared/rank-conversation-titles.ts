// Ranks ChatGPT conversation titles by how closely they match a query.
// A closer title comes first.

import type { SidebarConversation } from "@/providers/sites/chat-site.ts";

export function getFuzzyScore(title: string, query: string): number {
  const haystack = title.toLocaleLowerCase();
  const needle = query.trim().toLocaleLowerCase();
  const isQueryEmpty = needle.length == 0;

  if (isQueryEmpty) {
    return 0;
  }

  // Exact matches rank highest, then early direct matches; -1 means no match.
  const isTitleSameAsQuery = haystack == needle;

  if (isTitleSameAsQuery) {
    return 2_000;
  }

  const directIndex = haystack.indexOf(needle);
  const hasQueryInsideTitle = directIndex >= 0;

  if (hasQueryInsideTitle) {
    return 1_000 - directIndex;
  }

  let score = 0;
  let needleIndex = 0;
  let previousHitIndex = -1;
  let haystackIndex = 0;

  while (haystackIndex < haystack.length) {
    // Advance the query cursor only when this title character matches it.
    const isSameCharacter = haystack[haystackIndex] == needle[needleIndex];

    if (isSameCharacter) {
      const isNextToPreviousHit = previousHitIndex == haystackIndex - 1;

      // Adjacent letters score higher than scattered ones.
      if (isNextToPreviousHit) {
        score += 10;
      }

      if (isNextToPreviousHit == false) {
        score += 1;
      }

      previousHitIndex = haystackIndex;
      needleIndex += 1;

      const isWholeQueryFound = needleIndex == needle.length;

      if (isWholeQueryFound) {
        return score;
      }
    }

    haystackIndex += 1;
  }

  return -1;
}

export function rankConversations(
  conversations: SidebarConversation[],
  query?: string,
): SidebarConversation[] {
  if (query == null) {
    return conversations;
  }

  const isQueryEmpty = query.trim().length == 0;

  if (isQueryEmpty) {
    return conversations;
  }

  const searchQuery = query;

  function scoreConversation(
    conversation: SidebarConversation,
  ): SidebarConversation {
    return {
      ...conversation,
      score: getFuzzyScore(conversation.title, searchQuery),
    };
  }

  function hasScore(
    candidate: SidebarConversation,
  ): candidate is SidebarConversation & { score: number } {
    const score = candidate.score;

    if (score == null) {
      return false;
    }

    return score >= 0;
  }

  function compareConversations(
    firstConversation: SidebarConversation,
    secondConversation: SidebarConversation,
  ): number {
    const leftScore = firstConversation.score ?? 0;
    const rightScore = secondConversation.score ?? 0;

    return rightScore - leftScore;
  }

  return conversations
    .map(scoreConversation)
    .filter(hasScore)
    .sort(compareConversations);
}
