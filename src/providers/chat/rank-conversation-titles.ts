// Ranks ChatGPT conversation titles by how closely they match a query.
// A closer title comes first.

import type { SidebarConversation } from "@/providers/sites/chat-site.ts";

export function getFuzzyScore(title: string, query: string): number {
  const haystack = title.toLocaleLowerCase();
  const needle = query.trim().toLocaleLowerCase();
  const isQueryEmpty = needle.length == 0;

  if (isQueryEmpty) return 0;

  // Exact matches rank highest, then early direct matches; -1 means no match.
  const isExactMatch = haystack == needle;

  if (isExactMatch) return 2_000;

  const directIndex = haystack.indexOf(needle);
  const hasDirectMatch = directIndex >= 0;

  if (hasDirectMatch) return 1_000 - directIndex;

  var score = 0;
  var needleIndex = 0;
  var lastMatch = -1;
  var haystackIndex = 0;

  while (haystackIndex < haystack.length) {
    // Advance the query cursor only when this title character matches it.
    const isCharacterMatch = haystack[haystackIndex] == needle[needleIndex];

    if (isCharacterMatch) {
      const isAdjacentMatch = lastMatch == haystackIndex - 1;

      // Adjacent letters score higher than scattered ones.
      if (isAdjacentMatch) score += 10;
      if (isAdjacentMatch == false) score += 1;

      lastMatch = haystackIndex;
      needleIndex += 1;

      const isCompleteMatch = needleIndex == needle.length;

      if (isCompleteMatch) return score;
    }

    haystackIndex += 1;
  }

  return -1;
}

export function rankConversations(
  conversations: SidebarConversation[],
  query?: string,
): SidebarConversation[] {
  if (query == null) return conversations;

  const isQueryEmpty = query.trim().length == 0;
  if (isQueryEmpty) return conversations;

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

    if (score == null) return false;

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
