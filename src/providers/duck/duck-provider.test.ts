import { beforeEach, describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import { duck } from "./duck-provider.ts";

describe("DuckProvider", () => {
  let provider = duck;

  beforeEach(function assignDuck() {
    provider = duck;
  });

  test("treats the composer as signed in", async () => {
    const page = createIdleTab({
      async count(selector: string) {
        if (selector.includes("user-prompt")) {
          return 1;
        }

        return 0;
      },
    });
    const signedIn = await provider.isSignedIn(page);

    expect(signedIn).toBe(true);
  });

  test("clicks Ask when it is on the page", async () => {
    const clicked: string[][] = [];
    let pressedEnter = false;
    const page = createIdleTab({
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
    const filled: string[] = [];
    let pressedEnter = false;
    const page = createIdleTab({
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
