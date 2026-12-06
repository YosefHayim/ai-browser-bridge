import { describe, expect, test } from "vitest";
import { idleTab } from "@/providers/chatgpt/idle-tab.ts";
import { DuckProvider } from "./duck-provider.ts";

describe("DuckProvider", () => {
  test("treats the composer as signed in", async () => {
    const provider = new DuckProvider();
    const page = idleTab({
      async count(selector: string) {
        if (selector.includes("user-prompt")) return 1;

        return 0;
      },
    });
    const signedIn = await provider.isSignedIn(page);

    expect(signedIn).toBe(true);
  });

  test("clicks Ask when it is on the page", async () => {
    const provider = new DuckProvider();
    const clicked: string[][] = [];
    var pressedEnter = false;
    const page = idleTab({
      async fill() {
        return true;
      },
      async clickFirst(selectors: readonly string[]) {
        clicked.push([...selectors]);

        return true;
      },
      async evaluate() {
        return false as never;
      },
      async pressEnter() {
        pressedEnter = true;
      },
    });

    await provider.sendPrompt(page, "Reply with the single word ready.");

    expect(clicked).toEqual([['button[aria-label="Ask"]']]);
    expect(pressedEnter).toBe(false);
  });

  test("fills the composer and presses Enter", async () => {
    const provider = new DuckProvider();
    const filled: string[] = [];
    var pressedEnter = false;
    const page = idleTab({
      async fill(_selectors: readonly string[], prompt: string) {
        filled.push(prompt);

        return true;
      },
      async evaluate() {
        return true as never;
      },
      async pressEnter() {
        pressedEnter = true;
      },
    });

    await provider.sendPrompt(page, "Reply with the single word ready.");

    expect(filled).toEqual(["Reply with the single word ready."]);
    expect(pressedEnter).toBe(true);
  });
});
