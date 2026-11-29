import type { SidebarConversationRef } from "@/providers/types.ts";

export function fuzzyScore(title: string, query: string): number {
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

  let score = 0;
  let needleIndex = 0;
  let lastMatch = -1;

  for (let haystackIndex = 0; haystackIndex < haystack.length; haystackIndex += 1) {
    // Advance the query cursor only when this title character matches it.
    const isCharacterMatch = haystack[haystackIndex] == needle[needleIndex];
    if (isCharacterMatch == false) continue;

    const isAdjacentMatch = lastMatch == haystackIndex - 1;

    // Adjacent letters score higher than scattered ones.
    score += isAdjacentMatch ? 10 : 1;
    lastMatch = haystackIndex;
    needleIndex += 1;

    const isCompleteMatch = needleIndex == needle.length;
    if (isCompleteMatch) return score;
  }

  return -1;
}

export function rankConversations(
  conversations: SidebarConversationRef[],
  query?: string,
): SidebarConversationRef[] {
  if (query == null) return conversations;

  const isQueryEmpty = query.trim().length == 0;
  if (isQueryEmpty) return conversations;

  const searchQuery = query;

  function scoreConversation(conversation: SidebarConversationRef): SidebarConversationRef {
    return { ...conversation, score: fuzzyScore(conversation.title, searchQuery) };
  }

  function hasScore(
    candidate: SidebarConversationRef,
  ): candidate is SidebarConversationRef & { score: number } {
    const score = candidate.score;
    if (score == null) return false;
    return score >= 0;
  }

  function compareConversations(
    left: SidebarConversationRef,
    right: SidebarConversationRef,
  ): number {
    const leftScore = left.score ?? 0;
    const rightScore = right.score ?? 0;
    return rightScore - leftScore;
  }

  return conversations.map(scoreConversation).filter(hasScore).sort(compareConversations);
}
