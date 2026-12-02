import { describe, expect, test } from "vitest";
import { idleTab } from "@/providers/chatgpt/idle-tab.ts";
import { DeepSeekProvider } from "./provider.ts";

describe("DeepSeekProvider", () => {
  test("treats the sign-in page as signed out", async () => {
    const provider = new DeepSeekProvider();
    const page = idleTab({
      url() {
        return "https://chat.deepseek.com/sign_in";
      },
      async count() {
        return 1;
      },
    });
    const signedIn = await provider.isSignedIn(page);

    expect(signedIn).toBe(false);
  });

  test("treats the composer as signed in", async () => {
    const provider = new DeepSeekProvider();
    const page = idleTab({
      url() {
        return "https://chat.deepseek.com/";
      },
      async count(selector: string) {
        if (selector.includes("Message DeepSeek")) return 1;

        return 0;
      },
    });
    const signedIn = await provider.isSignedIn(page);

    expect(signedIn).toBe(true);
  });

  test("fills the composer and presses Enter", async () => {
    const provider = new DeepSeekProvider();
    const filled: string[] = [];
    let pressedEnter = false;
    const page = idleTab({
      async fill(_selectors: readonly string[], prompt: string) {
        filled.push(prompt);

        return true;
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
