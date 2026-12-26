import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import { claude } from "@/providers/claude/claude.ts";
import { duck } from "@/providers/duck/duck-provider.ts";
import {
  clickListedModel,
  getListedModelNames,
  type ListedModelClick,
} from "@/providers/shared-page/choice-menu.ts";

const claudeChoiceSelector = '[role="menuitem"], [role="menuitemradio"]';
const duckChoiceSelector =
  '[role="menuitem"], [role="menuitemradio"], [role="option"]';

describe("chooseModel", () => {
  test("chooses the model name the page shows", async () => {
    const clicked: ListedModelClick[] = [];
    const listedSelectors: string[] = [];
    const page = createIdleTab({
      async clickFirst() {
        return true;
      },
      async evaluate(browserFunction, argument) {
        if (browserFunction.name == "getListedModelNames") {
          if (typeof argument == "string") {
            listedSelectors.push(argument);
          }

          return ["Opus", "Sonnet"] as never;
        }

        if (
          browserFunction.name == "clickListedModel" &&
          isListedModelClick(argument)
        ) {
          clicked.push(argument);

          return true as never;
        }

        if (browserFunction.name == "getControlLabel") {
          return "Sonnet" as never;
        }

        return false as never;
      },
    });

    await claude.chooseModel(page, "sonnet");

    expect(clicked).toEqual([
      { choiceSelector: claudeChoiceSelector, choiceName: "Sonnet" },
    ]);
    expect(listedSelectors).toEqual([claudeChoiceSelector]);
  });

  test("finds a Claude model that sits behind More models", async () => {
    const clickedModels: string[] = [];
    let areMoreModelsShown = false;
    const page = createIdleTab({
      async clickFirst() {
        return true;
      },
      async clickText(label) {
        areMoreModelsShown = label == "More models";

        return areMoreModelsShown;
      },
      async evaluate(browserFunction, argument) {
        if (browserFunction.name == "getListedModelNames") {
          if (areMoreModelsShown) {
            return ["Opus 5.6", "More models", "Sonnet 5.6"] as never;
          }

          return ["Opus 5.6", "More models"] as never;
        }

        if (
          browserFunction.name == "clickListedModel" &&
          isListedModelClick(argument)
        ) {
          clickedModels.push(argument.choiceName);

          return true as never;
        }

        return "Sonnet 5.6" as never;
      },
    });

    await claude.chooseModel(page, "Sonnet 5.6");

    expect(clickedModels).toEqual(["Sonnet 5.6"]);
  });

  test("refuses a model the page does not show", async () => {
    const page = createIdleTab({
      async clickFirst() {
        return true;
      },
      async evaluate(browserFunction) {
        if (browserFunction.name == "getListedModelNames") {
          return ["Opus"] as never;
        }

        return false as never;
      },
    });

    await expect(claude.chooseModel(page, "missing")).rejects.toThrow(
      "Could not choose missing on this Claude page. Available models: Opus.",
    );
  });

  test("refuses a model the account cannot use, without clicking it", async () => {
    const pageReads: string[] = [];
    const page = createIdleTab({
      async clickFirst() {
        return true;
      },
      async evaluate(browserFunction) {
        pageReads.push(browserFunction.name);

        if (browserFunction.name == "getListedModelNames") {
          return ["Opus", "Sonnet (locked)"] as never;
        }

        return true as never;
      },
    });

    await expect(claude.chooseModel(page, "sonnet")).rejects.toThrow(
      "Sonnet is locked on this Claude account.",
    );
    expect(pageReads).not.toContain("clickListedModel");
  });

  test("opens Duck with its model button", async () => {
    const opened: string[][] = [];
    const listedSelectors: string[] = [];
    const clicked: ListedModelClick[] = [];
    const page = createIdleTab({
      async clickFirst(selectors) {
        opened.push([...selectors]);

        return true;
      },
      async evaluate(browserFunction, argument) {
        if (browserFunction.name == "getListedModelNames") {
          if (typeof argument == "string") {
            listedSelectors.push(argument);
          }

          return ["GPT"] as never;
        }

        if (
          browserFunction.name == "clickListedModel" &&
          isListedModelClick(argument)
        ) {
          clicked.push(argument);

          return true as never;
        }

        if (browserFunction.name == "getControlLabel") {
          return "GPT" as never;
        }

        return false as never;
      },
    });

    await duck.chooseModel(page, "gpt");

    expect(opened[0]).toEqual(['[data-testid="model-picker-button"]']);
    expect(listedSelectors).toEqual([duckChoiceSelector]);
    expect(clicked).toEqual([
      { choiceSelector: duckChoiceSelector, choiceName: "GPT" },
    ]);
  });
});

describe("listed model menu", () => {
  test("reads the names and clicks the matching choice", () => {
    const savedDocument = globalThis.document;
    const hadDocument = Object.hasOwn(globalThis, "document");
    const savedHtmlElement = globalThis.HTMLElement;
    const hadHtmlElement = Object.hasOwn(globalThis, "HTMLElement");

    class ChoiceElement {
      textContent: string;
      wasClicked = false;

      constructor(shownName: string) {
        this.textContent = shownName;
      }

      click(): void {
        this.wasClicked = true;
      }
    }

    const opusElement = new ChoiceElement(" Opus \n");
    const sonnetElement = new ChoiceElement("Sonnet");

    function queryChoiceElements(): ChoiceElement[] {
      return [opusElement, sonnetElement];
    }

    globalThis.HTMLElement = ChoiceElement as unknown as typeof HTMLElement;
    globalThis.document = {
      querySelectorAll: queryChoiceElements,
    } as unknown as Document;

    try {
      expect(getListedModelNames(claudeChoiceSelector)).toEqual([
        "Opus",
        "Sonnet",
      ]);

      const clickedSonnet = clickListedModel({
        choiceSelector: claudeChoiceSelector,
        choiceName: "Sonnet",
      });

      expect(clickedSonnet).toBe(true);
      expect(sonnetElement.wasClicked).toBe(true);
      expect(opusElement.wasClicked).toBe(false);

      const clickedMissing = clickListedModel({
        choiceSelector: claudeChoiceSelector,
        choiceName: "Missing",
      });

      expect(clickedMissing).toBe(false);
    } finally {
      if (hadDocument) {
        globalThis.document = savedDocument;
      } else {
        Reflect.deleteProperty(globalThis, "document");
      }

      if (hadHtmlElement) {
        globalThis.HTMLElement = savedHtmlElement;
      } else {
        Reflect.deleteProperty(globalThis, "HTMLElement");
      }
    }
  });
});

function isListedModelClick(
  listedClick: unknown,
): listedClick is ListedModelClick {
  if (listedClick == null) {
    return false;
  }

  if (typeof listedClick != "object") {
    return false;
  }

  if ("choiceName" in listedClick == false) {
    return false;
  }

  if ("choiceSelector" in listedClick == false) {
    return false;
  }

  if (typeof listedClick.choiceName != "string") {
    return false;
  }

  if (typeof listedClick.choiceSelector != "string") {
    return false;
  }

  return true;
}
