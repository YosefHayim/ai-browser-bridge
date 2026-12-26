import { describe, expect, test } from "vitest";
import { parseDesignAction } from "@/providers/design/parse-action.ts";

describe("parseDesignAction", () => {
  test("a new design uses every word as the prompt, with the chosen model", () => {
    const turn = { model: "Sonnet", reasoning: "Low" };

    expect(parseDesignAction(["create", "A", "landing", "page"], turn)).toEqual(
      {
        name: "create",
        prompt: "A landing page",
        turn,
      },
    );
  });

  test("a design can be named by its id or by its link", () => {
    const designLink = "https://claude.ai/artifact/N5kZvkp44X51Y6?org=1";

    expect(parseDesignAction(["open", "N5kZvkp44X51Y6"], {})).toEqual({
      name: "open",
      designId: "N5kZvkp44X51Y6",
    });
    expect(parseDesignAction(["open", designLink], {})).toEqual({
      name: "open",
      designId: "N5kZvkp44X51Y6",
    });
  });

  test("a change names the design first and the change after it", () => {
    expect(
      parseDesignAction(["send", "design-1", "Make", "it", "red"], {}),
    ).toEqual({
      name: "send",
      designId: "design-1",
      message: "Make it red",
      turn: {},
    });
  });

  test("an export folder can have spaces in its name", () => {
    expect(
      parseDesignAction(["export", "design-1", "PDF", "My", "designs"], {}),
    ).toEqual({
      name: "export",
      designId: "design-1",
      format: "pdf",
      directory: "My designs",
    });
  });

  test.each([
    { words: ["create"], problem: "Say what to design" },
    { words: ["send", "design-1"], problem: "Say what to change" },
    { words: ["send"], problem: "Pass a design id or link" },
    { words: ["open"], problem: "Pass a design id or link" },
    { words: ["export", "design-1", "docx", "out"], problem: "Pass a format" },
    { words: ["export", "design-1", "pdf"], problem: "Pass a folder" },
    { words: ["list", "landing"], problem: "takes no words" },
    { words: [], problem: "Use bridge design list, create" },
  ])("$words stops and says what is missing", ({ words, problem }) => {
    expect(() => parseDesignAction(words, {})).toThrow(problem);
  });

  test.each([
    { oldCommand: "list-projects", replacement: "Use bridge design list." },
    { oldCommand: "download-zip", replacement: "zip <folder>" },
    { oldCommand: "choose-model", replacement: "--model" },
    { oldCommand: "share", replacement: "Share the design in Claude." },
  ])(
    "the old $oldCommand command says what to use now",
    ({ oldCommand, replacement }) => {
      const readOldCommand = () => parseDesignAction([oldCommand, "p1"], {});

      expect(readOldCommand).toThrow("Claude Design moved into Claude");
      expect(readOldCommand).toThrow(replacement);
    },
  );
});
