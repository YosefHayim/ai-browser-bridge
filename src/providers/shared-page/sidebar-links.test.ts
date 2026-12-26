import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import { claude } from "@/providers/claude/claude.ts";

describe("listConversations with the site search", () => {
  test("returns Claude's own matches in its order and closes the search", async () => {
    const typedQueries: string[] = [];
    let escapeCount = 0;
    const page = createIdleTab({
      async clickFirst() {
        return true;
      },
      async fill(_selectors, query) {
        typedQueries.push(query);

        return true;
      },
      async pressEscape() {
        escapeCount += 1;
      },
      async evaluate(browserFunction) {
        if (browserFunction.name == "getClaudeFoundLinks") {
          return [
            { href: "https://claude.ai/chat/second-id", title: "Budget notes" },
            { href: "https://claude.ai/chat/first-id", title: "Trip plan" },
          ] as never;
        }

        return [] as never;
      },
    });

    const conversations = await claude.listConversations(page, "plan");

    expect(conversations.map(pickConversationId)).toEqual([
      "second-id",
      "first-id",
    ]);
    expect(typedQueries).toEqual(["plan"]);
    expect(escapeCount).toBe(1);
  });

  test("says so when the search button is missing", async () => {
    const page = createIdleTab({
      async clickFirst() {
        return false;
      },
    });

    await expect(claude.listConversations(page, "plan")).rejects.toThrow(
      "Could not open Claude search.",
    );
  });

  test("reads the sidebar when there is no query", async () => {
    const page = createIdleTab({
      async count() {
        return 1;
      },
      async evaluate(browserFunction) {
        if (browserFunction.name == "getSidebarLinks") {
          return [
            { href: "https://claude.ai/chat/only-id", title: "Trip plan" },
          ] as never;
        }

        return [] as never;
      },
    });

    const conversations = await claude.listConversations(page);

    expect(conversations.map(pickConversationId)).toEqual(["only-id"]);
  });

  test("waits for a sidebar that the page draws after it opens", async () => {
    // A page that just opened has no chat links yet. They appear on the third check.
    let sidebarCheckCount = 0;
    const page = createIdleTab({
      async count() {
        sidebarCheckCount += 1;

        if (sidebarCheckCount < 3) {
          return 0;
        }

        return 1;
      },
      async evaluate(browserFunction) {
        const isSidebarDrawn = sidebarCheckCount >= 3;

        if (browserFunction.name == "getSidebarLinks" && isSidebarDrawn) {
          return [
            { href: "https://claude.ai/chat/late-id", title: "Trip plan" },
          ] as never;
        }

        return [] as never;
      },
    });

    const conversations = await claude.listConversations(page);

    expect(conversations.map(pickConversationId)).toEqual(["late-id"]);
  });
});

function pickConversationId(conversation: { id: string }): string {
  return conversation.id;
}
