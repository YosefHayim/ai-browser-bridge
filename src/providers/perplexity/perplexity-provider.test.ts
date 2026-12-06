import { describe, expect, test } from "vitest";
import { idleTab } from "@/providers/chatgpt/idle-tab.ts";
import { PerplexityProvider } from "./perplexity-provider.ts";

describe("PerplexityProvider", () => {
  test("treats a sign-in button as signed out", async () => {
    const provider = new PerplexityProvider();
    const page = idleTab({
      async count(selector: string) {
        if (selector.includes("Sign in")) return 1;

        return 0;
      },
    });
    const signedIn = await provider.isSignedIn(page);

    expect(signedIn).toBe(false);
  });

  test("treats the composer as signed in", async () => {
    const provider = new PerplexityProvider();
    const page = idleTab({
      async count(selector: string) {
        if (selector.includes("Ask anything")) return 1;

        return 0;
      },
    });
    const signedIn = await provider.isSignedIn(page);

    expect(signedIn).toBe(true);
  });

  test("fills the composer and clicks submit", async () => {
    const provider = new PerplexityProvider();
    const filled: string[] = [];
    const clicked: string[][] = [];
    const page = idleTab({
      async fill(_selectors: readonly string[], prompt: string) {
        filled.push(prompt);

        return true;
      },
      async clickFirst(selectors: readonly string[]) {
        clicked.push([...selectors]);

        return true;
      },
    });

    await provider.sendPrompt(page, "Reply with the single word ready.");

    expect(filled).toEqual(["Reply with the single word ready."]);
    expect(clicked[0]?.[0]).toBe('button[aria-label="Submit"]');
  });
});
