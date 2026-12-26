import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import { chatgpt } from "@/providers/chatgpt/chatgpt-provider.ts";
import { claude } from "@/providers/claude/claude.ts";
import { duck } from "@/providers/duck/duck-provider.ts";
import { gemini } from "@/providers/gemini/gemini.ts";
import {
  clickListedModel,
  getListedModelNames,
  type ListedModelClick,
} from "@/providers/shared-page/browser-chat.ts";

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

describe("listConversations with the site search", () => {
  test("returns Claude's own matches in its order and closes the search", async () => {
    const typedQueries: string[] = [];
    let escapeCount = 0;
    const page = createIdleTab({
      async clickFirst() {
        return true;
      },
      async fill(_selectors, query) {
        typedQueries.push(query);

        return true;
      },
      async pressEscape() {
        escapeCount += 1;
      },
      async evaluate(browserFunction) {
        if (browserFunction.name == "getClaudeFoundLinks") {
          return [
            { href: "https://claude.ai/chat/second-id", title: "Budget notes" },
            { href: "https://claude.ai/chat/first-id", title: "Trip plan" },
          ] as never;
        }

        return [] as never;
      },
    });

    const conversations = await claude.listConversations(page, "plan");

    expect(conversations.map(pickConversationId)).toEqual([
      "second-id",
      "first-id",
    ]);
    expect(typedQueries).toEqual(["plan"]);
    expect(escapeCount).toBe(1);
  });

  test("says so when the search button is missing", async () => {
    const page = createIdleTab({
      async clickFirst() {
        return false;
      },
    });

    await expect(claude.listConversations(page, "plan")).rejects.toThrow(
      "Could not open Claude search.",
    );
  });

  test("reads the sidebar when there is no query", async () => {
    const page = createIdleTab({
      async count() {
        return 1;
      },
      async evaluate(browserFunction) {
        if (browserFunction.name == "getSidebarLinks") {
          return [
            { href: "https://claude.ai/chat/only-id", title: "Trip plan" },
          ] as never;
        }

        return [] as never;
      },
    });

    const conversations = await claude.listConversations(page);

    expect(conversations.map(pickConversationId)).toEqual(["only-id"]);
  });

  test("waits for a sidebar that the page draws after it opens", async () => {
    // A page that just opened has no chat links yet. They appear on the third check.
    let sidebarCheckCount = 0;
    const page = createIdleTab({
      async count() {
        sidebarCheckCount += 1;

        if (sidebarCheckCount < 3) {
          return 0;
        }

        return 1;
      },
      async evaluate(browserFunction) {
        const isSidebarDrawn = sidebarCheckCount >= 3;

        if (browserFunction.name == "getSidebarLinks" && isSidebarDrawn) {
          return [
            { href: "https://claude.ai/chat/late-id", title: "Trip plan" },
          ] as never;
        }

        return [] as never;
      },
    });

    const conversations = await claude.listConversations(page);

    expect(conversations.map(pickConversationId)).toEqual(["late-id"]);
  });
});

function pickConversationId(conversation: { id: string }): string {
  return conversation.id;
}
