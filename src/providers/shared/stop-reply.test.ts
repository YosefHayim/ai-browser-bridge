import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import { chatgpt } from "@/providers/chatgpt/chatgpt-provider.ts";
import { claude } from "@/providers/claude/claude.ts";
import { gemini } from "@/providers/gemini/gemini.ts";

describe("stopReply", () => {
  test("clicks the stop control", async () => {
    const clicked: string[][] = [];
    const page = createIdleTab({
      async clickFirst(selectors) {
        clicked.push([...selectors]);

        return true;
      },
    });

    await claude.stopReply(page);

    expect(clicked).toEqual([['button[aria-label="Stop response"]']]);
  });

  test("clicks the Gemini stop control", async () => {
    const clicked: string[][] = [];
    const page = createIdleTab({
      async clickFirst(selectors) {
        clicked.push([...selectors]);

        return true;
      },
    });

    await gemini.stopReply(page);

    expect(clicked).toEqual([['button[aria-label="Stop response"]']]);
  });

  test("says so when the stop control is gone", async () => {
    const page = createIdleTab({
      async clickFirst() {
        return false;
      },
    });

    await expect(gemini.stopReply(page)).rejects.toThrow(
      "Could not stop this Gemini reply.",
    );
  });

  test("clicks the ChatGPT stop control", async () => {
    const clicked: string[][] = [];
    const page = createIdleTab({
      async clickFirst(selectors) {
        clicked.push([...selectors]);

        return true;
      },
    });

    await chatgpt.stopReply(page);

    expect(clicked[0]?.[0]).toContain('button[aria-label="Stop generating"]');
    expect(clicked[0]?.[0]).toContain('button[data-testid="stop-button"]');
  });
});
