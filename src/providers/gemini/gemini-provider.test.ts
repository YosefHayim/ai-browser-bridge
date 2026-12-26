import { beforeEach, describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import { gemini } from "./gemini.ts";

describe("GeminiProvider", () => {
  let provider = gemini;

  beforeEach(function assignGemini() {
    provider = gemini;
  });

  test("treats a sign-in button as signed out", async () => {
    const page = createIdleTab({
      async count(selector: string) {
        if (selector.includes("Sign in")) {
          return 1;
        }

        return 0;
      },
    });
    const signedIn = await provider.isSignedIn(page);

    expect(signedIn).toBe(false);
  });

  test("treats the composer as signed in", async () => {
    const page = createIdleTab({
      async count(selector: string) {
        if (selector.includes("Enter a prompt for Gemini")) {
          return 1;
        }

        return 0;
      },
    });
    const signedIn = await provider.isSignedIn(page);

    expect(signedIn).toBe(true);
  });

  test("fills the composer and clicks send", async () => {
    const filled: string[] = [];
    const clicked: string[][] = [];
    const page = createIdleTab({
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
    expect(clicked[0]?.[0]).toBe('button[aria-label="Send message"]');
  });
});
