import { beforeEach, describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import { arena } from "./arena-provider.ts";

describe("ArenaProvider", () => {
  let provider = arena;

  beforeEach(function assignArena() {
    provider = arena;
  });

  test("treats Log in as signed out", async () => {
    const page = createIdleTab({
      async count() {
        return 0;
      },
      async evaluate() {
        return true as never;
      },
    });
    const signedIn = await provider.isSignedIn(page);

    expect(signedIn).toBe(false);
  });

  test("treats the Chat composer as signed in", async () => {
    const page = createIdleTab({
      async count(selector: string) {
        if (selector.includes("[contenteditable='true']")) {
          return 1;
        }

        return 0;
      },
    });
    const signedIn = await provider.isSignedIn(page);

    expect(signedIn).toBe(true);
  });

  test("clicks Arena's stop control", async () => {
    const clicked: string[][] = [];
    const page = createIdleTab({
      async clickFirst(selectors: readonly string[]) {
        clicked.push([...selectors]);

        return true;
      },
    });

    await provider.stopReply(page);

    expect(clicked).toEqual([['button[aria-label="Stop generation"]']]);
  });

  test("fills the composer and clicks send", async () => {
    const filled: string[] = [];
    const usedSelectors: string[][] = [];
    const clicked: string[][] = [];
    const page = createIdleTab({
      async fill(selectors: readonly string[], prompt: string) {
        usedSelectors.push([...selectors]);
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
    expect(usedSelectors[0]?.[0]).toBe(
      ".editor-content [contenteditable='true']",
    );
    expect(clicked[0]?.[0]).toBe('button[aria-label="Send message"]');
  });

  test("stops when Arena shows its security check after send", async () => {
    const page = createIdleTab({
      async fill() {
        return true;
      },
      async clickFirst() {
        return true;
      },
      async evaluate(browserFunction: (...pageArguments: never) => unknown) {
        const isSecurityCheckQuestion =
          browserFunction.name == "isArenaSecurityCheckShowing";

        if (isSecurityCheckQuestion) {
          return true as never;
        }

        return false as never;
      },
    });

    await expect(
      provider.sendPrompt(page, "Reply with the single word ready."),
    ).rejects.toThrow("Arena is showing a security check.");
  });

  test("opens direct and battle at their addresses", async () => {
    const addresses: string[] = [];
    const page = createIdleTab({
      async goto(address: string) {
        addresses.push(address);
      },
    });

    await provider.openMode(page, "direct");
    await provider.openMode(page, "battle");
    await provider.openMode(page, "Side by Side");

    expect(addresses).toEqual([
      "https://arena.ai/code/direct",
      "https://arena.ai/code",
      "https://arena.ai/text/side-by-side",
    ]);
  });

  test("refuses an unknown mode", async () => {
    const page = createIdleTab();

    await expect(provider.openMode(page, "code")).rejects.toThrow(
      "Could not choose code on this Arena page.",
    );
  });
});
