import { describe, expect, test } from "vitest";
import { chatgpt } from "@/providers/chatgpt/chatgpt-provider.ts";
import { idleTab } from "@/providers/chatgpt/idle-tab.ts";
import { claude } from "@/providers/claude/claude.ts";
import { duck } from "@/providers/duck/duck-provider.ts";
import { gemini } from "@/providers/gemini/gemini.ts";

describe("chooseModel", () => {
  test("chooses the model name the page shows", async () => {
    const clicked: string[] = [];
    const page = idleTab({
      async clickFirst() {
        return true;
      },
      async evaluate(browserFunction, argument) {
        if (browserFunction.name == "getClaudeModelNames") {
          return ["Opus", "Sonnet"] as never;
        }

        if (browserFunction.name == "clickClaudeModel") {
          if (typeof argument == "string") clicked.push(argument);

          return true as never;
        }

        if (browserFunction.name == "readControlLabel") {
          return "Sonnet" as never;
        }

        return false as never;
      },
    });

    await claude.chooseModel(page, "sonnet");

    expect(clicked).toEqual(["Sonnet"]);
  });

  test("refuses a model the page does not show", async () => {
    const page = idleTab({
      async clickFirst() {
        return true;
      },
      async evaluate(browserFunction) {
        if (browserFunction.name == "getClaudeModelNames") {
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
    const page = idleTab({
      async clickFirst(selectors) {
        opened.push([...selectors]);

        return true;
      },
      async evaluate(browserFunction, argument) {
        if (browserFunction.name == "getDuckModelNames") {
          return ["GPT"] as never;
        }

        if (
          browserFunction.name == "clickDuckModel" &&
          typeof argument == "string"
        ) {
          return true as never;
        }

        if (browserFunction.name == "readControlLabel") {
          return "GPT" as never;
        }

        return false as never;
      },
    });

    await duck.chooseModel(page, "gpt");

    expect(opened[0]).toEqual(['[data-testid="model-picker-button"]']);
  });
});

describe("stopReply", () => {
  test("clicks the stop control", async () => {
    const clicked: string[][] = [];
    const page = idleTab({
      async clickFirst(selectors) {
        clicked.push([...selectors]);

        return true;
      },
    });

    await claude.stopReply(page);

    expect(clicked).toEqual([['button[aria-label="Stop response"]']]);
  });

  test("refuses a site with no stop control", async () => {
    const page = idleTab();

    await expect(gemini.stopReply(page)).rejects.toThrow(
      "Gemini ask does not take --stop.",
    );
  });

  test("clicks the ChatGPT stop control", async () => {
    const clicked: string[][] = [];
    const page = idleTab({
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
