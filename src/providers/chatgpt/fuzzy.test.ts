import { describe, expect, test } from "vitest";
import type { SidebarConversationRef } from "@/providers/types.ts";
import { fuzzyScore, rankConversations } from "./fuzzy.ts";

describe("fuzzyScore", () => {
  test("prefers direct matches", () => {
    const directScore = fuzzyScore("MCP connector setup", "mcp");
    const scatteredScore = fuzzyScore("model picker", "mcp");

    expect(directScore).toBeGreaterThan(scatteredScore);
  });

  test("returns -1 when characters are missing", () => {
    expect(fuzzyScore("model picker", "xyz")).toBe(-1);
  });
});

describe("rankConversations", () => {
  test("filters and sorts by fuzzy score", () => {
    const conversations: SidebarConversationRef[] = [
      { id: "1", title: "Model picker", href: "/c/1" },
      { id: "2", title: "MCP connector setup", href: "/c/2" },
      { id: "3", title: "mcp", href: "/c/3" },
    ];

    const ranked = rankConversations(conversations, "mcp");

    expect(ranked.map(readConversationId)).toEqual(["3", "2"]);
  });
});

function readConversationId(conversation: SidebarConversationRef): string {
  return conversation.id;
}
