import { describe, expect, test } from "vitest";
import {
  getFuzzyScore,
  rankConversations,
} from "@/providers/shared-page/rank-conversation-titles.ts";
import type { SidebarConversation } from "@/providers/sites/chat-site.ts";

describe("getFuzzyScore", () => {
  test("prefers direct matches", () => {
    const directScore = getFuzzyScore("MCP connector setup", "mcp");
    const scatteredScore = getFuzzyScore("model picker", "mcp");

    expect(directScore).toBeGreaterThan(scatteredScore);
  });

  test("returns -1 when characters are missing", () => {
    expect(getFuzzyScore("model picker", "xyz")).toBe(-1);
  });
});

describe("rankConversations", () => {
  test("filters and sorts by fuzzy score", () => {
    const conversations: SidebarConversation[] = [
      { id: "1", title: "Model picker", href: "/c/1" },
      { id: "2", title: "MCP connector setup", href: "/c/2" },
      { id: "3", title: "mcp", href: "/c/3" },
    ];

    const ranked = rankConversations(conversations, "mcp");

    expect(ranked.map(pickConversationId)).toEqual(["3", "2"]);
  });
});

function pickConversationId(conversation: SidebarConversation): string {
  return conversation.id;
}
