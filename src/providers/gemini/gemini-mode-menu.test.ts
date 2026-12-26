import { afterEach, describe, expect, test, vi } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import { gemini } from "./gemini.ts";

const modeMenuSelector =
  '[data-test-id="gem-mode-menu"] [role="menuitemradio"]';

// Stands in for the page's elements, so the real page functions run here.
class ShownElement {
  readonly shownName: string;
  readonly isLocked: boolean;
  clickCount = 0;

  constructor(shownName: string, isLocked: boolean) {
    this.shownName = shownName;
    this.isLocked = isLocked;
  }

  querySelector(selector: string): { textContent: string } | null {
    if (selector == "gem-menu-item-content span") {
      return { textContent: ` ${this.shownName} ` };
    }

    if (selector == 'mat-icon[fonticon="lock"]' && this.isLocked) {
      return { textContent: "" };
    }

    return null;
  }

  click(): void {
    this.clickCount += 1;
  }
}

interface GeminiModePage {
  autoMode: ShownElement;
  lockedMode: ShownElement;
}

// The Upload files menu is on the page too. Only the mode menu holds modes.
function showGeminiModeMenu(): GeminiModePage {
  const autoMode = new ShownElement("Auto", false);
  const lockedMode = new ShownElement("Deeper analysis", true);
  const uploadChoice = new ShownElement("Upload files", false);

  vi.stubGlobal("HTMLElement", ShownElement);
  vi.stubGlobal("document", {
    querySelectorAll(selector: string) {
      if (selector == modeMenuSelector) {
        return [autoMode, lockedMode];
      }

      return [uploadChoice];
    },
    querySelector() {
      return { textContent: "Auto" };
    },
  });

  return { autoMode, lockedMode };
}

// A page whose page functions run in this process.
function createGeminiPage() {
  return createIdleTab({
    async clickFirst() {
      return true;
    },
    async evaluate(browserFunction, argument) {
      return (await browserFunction(argument as never)) as never;
    },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

// The mode menu paints Auto first and its other rows a moment later.
function showGeminiModeMenuPaintingLate(): GeminiModePage {
  const autoMode = new ShownElement("Auto", false);
  const lockedMode = new ShownElement("Deeper analysis", true);
  let readCount = 0;

  vi.stubGlobal("HTMLElement", ShownElement);
  vi.stubGlobal("document", {
    querySelectorAll() {
      readCount += 1;

      if (readCount == 1) {
        return [autoMode];
      }

      return [autoMode, lockedMode];
    },
    querySelector() {
      return { textContent: "Auto" };
    },
  });

  return { autoMode, lockedMode };
}

const lockedModeError =
  'Deeper analysis is locked on this Gemini account. Pick a choice without "(locked)". Available models: Auto, Deeper analysis (locked).';

describe("gemini.chooseModel", () => {
  test("lists the mode picker choices, not the upload menu", async () => {
    showGeminiModeMenu();

    await expect(gemini.chooseModel(createGeminiPage(), "Pro")).rejects.toThrow(
      "Could not choose Pro on this Gemini page. Available models: Auto, Deeper analysis (locked).",
    );
  });

  test("clicks the mode with the asked name", async () => {
    const modePage = showGeminiModeMenu();

    await gemini.chooseModel(createGeminiPage(), "auto");

    expect(modePage.autoMode.clickCount).toBe(1);
  });

  test("refuses a locked mode by its name, closes the menu, and clicks nothing", async () => {
    const modePage = showGeminiModeMenu();
    let menuClicks = 0;
    const page = createIdleTab({
      async clickFirst() {
        menuClicks += 1;

        return true;
      },
      async evaluate(browserFunction, argument) {
        return (await browserFunction(argument as never)) as never;
      },
    });

    await expect(gemini.chooseModel(page, "Deeper analysis")).rejects.toThrow(
      lockedModeError,
    );
    expect(modePage.lockedMode.clickCount).toBe(0);
    expect(modePage.autoMode.clickCount).toBe(0);
    // One click opened the menu and one closed it.
    expect(menuClicks).toBe(2);
  });

  test("refuses a locked mode asked by its listed (locked) name", async () => {
    const modePage = showGeminiModeMenu();

    await expect(
      gemini.chooseModel(createGeminiPage(), "Deeper analysis (locked)"),
    ).rejects.toThrow(lockedModeError);
    expect(modePage.lockedMode.clickCount).toBe(0);
  });

  test("finds a mode the menu paints after the first row", async () => {
    showGeminiModeMenuPaintingLate();

    await expect(
      gemini.chooseModel(createGeminiPage(), "Deeper analysis"),
    ).rejects.toThrow(lockedModeError);
  });
});
