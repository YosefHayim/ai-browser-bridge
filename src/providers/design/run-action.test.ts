import { expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { HoldingBrowser } from "@/chat/holding-browser.ts";
import {
  findNewDesign,
  runDesignAction,
} from "@/providers/design/run-action.ts";

// Gives every design command this one tab.
class DesignChrome extends HoldingBrowser {
  readonly designTab: ChromeTab;

  constructor(designTab: ChromeTab) {
    super();
    this.designTab = designTab;
  }

  override async openSeparatePage(url: string): Promise<ChromeTab> {
    await this.designTab.goto(url);

    return this.designTab;
  }
}

test("a change is refused while Claude still works on the design", async () => {
  const typedWords: string[] = [];
  let address = "";
  const designTab = createIdleTab({
    url() {
      return address;
    },
    async goto(url) {
      address = url;
    },
    async count(selector) {
      const isShown =
        selector.includes("Share") || selector.includes("Stop response");

      return Number(isShown);
    },
    async clickFirst() {
      address = "https://claude.ai/chat/chat-1?artifact=design-1";

      return true;
    },
    async fill(_selectors, words) {
      typedWords.push(words);

      return true;
    },
    async evaluate() {
      return [{ speaker: "You", text: "Make a board" }] as never;
    },
  });

  const change = runDesignAction(new DesignChrome(designTab), {
    name: "send",
    designId: "design-1",
    message: "Make it red",
    turn: {},
  });

  await expect(change).rejects.toThrow("Claude is still working");
  expect(typedWords).toEqual([]);
});

test("a design that does not open is reported, and nothing is sent", async () => {
  const signInTab = createIdleTab({
    url() {
      return "https://claude.ai/login";
    },
  });

  const opening = runDesignAction(new DesignChrome(signInTab), {
    name: "open",
    designId: "design-1",
  });

  await expect(opening).rejects.toThrow("Claude is not signed in");
});

test("the new design is the one that was not listed before", () => {
  const oldDesign = { id: "old", title: "Board", url: "https://claude.ai/a" };
  const newDesign = { id: "new", title: "Board", url: "https://claude.ai/b" };
  const otherDesign = {
    id: "other",
    title: "Deck",
    url: "https://claude.ai/c",
  };

  expect(findNewDesign([oldDesign], [newDesign, oldDesign])).toEqual(newDesign);
  expect(findNewDesign([oldDesign], [oldDesign])).toBeUndefined();
  expect(
    findNewDesign([oldDesign], [newDesign, otherDesign, oldDesign]),
  ).toBeUndefined();
});
