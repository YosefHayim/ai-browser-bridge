import { describe, expect, test, vi } from "vitest";
import { callBackgroundChrome } from "@/background-chrome/send-call.ts";
import { getCommandHelp } from "./command-help.ts";
import { runDesignCommand } from "./commands/design.ts";
import { runFlowCommand } from "./commands/flow.ts";
import { type CliCommandName, parseCli } from "./parse-args.ts";

// No test here may reach the real bridge Chrome, even when a refusal is missing.
vi.mock(import("@/background-chrome/send-call.ts"), async (importOriginal) => {
  const sendCallModule = await importOriginal();

  return {
    ...sendCallModule,
    callBackgroundChrome: vi.fn(),
  };
});

const commandsInHelp: CliCommandName[] = [
  "doctor",
  "status",
  "ask",
  "ask-many",
  "ask-series",
  "relay",
  "conversations",
  "thread",
  "retry",
  "wait",
  "dot",
  "projects",
  "tasks",
  "download",
  "rewind",
  "connector",
  "flow",
  "design",
  "skill",
  "chrome",
  "cache",
];

// "[--file <path>]" names the option "--file".
function listOptionsInHelp(commandName: CliCommandName): string[] {
  const options = new Set<string>();
  const commandHelp = getCommandHelp(commandName);
  // The summary above "Usage:" can name an option of another command.
  const usage = commandHelp.slice(commandHelp.indexOf("Usage:"));

  for (const helpWord of usage.split(" ")) {
    const optionStart = helpWord.indexOf("--");

    if (optionStart < 0) {
      continue;
    }

    let option = "--";

    for (const character of helpWord.slice(optionStart + 2)) {
      const isOptionCharacter =
        (character >= "a" && character <= "z") || character == "-";

      if (isOptionCharacter == false) {
        break;
      }

      option += character;
    }

    if (option.length > 2) {
      options.add(option);
    }
  }

  return [...options];
}

describe("options a command does not use", () => {
  test.each([
    { words: ["ask-many", "list.json", "--model", "GPT"], option: "--model" },
    { words: ["ask-series", "list.json", "--search"], option: "--search" },
    { words: ["ask-series", "list.json", "--research"], option: "--research" },
    { words: ["ask-series", "list.json", "--file", "a"], option: "--file" },
    { words: ["relay", "--to", "claude", "--model", "GPT"], option: "--model" },
    { words: ["design", "open", "d1", "--out", "a"], option: "--out" },
    { words: ["rewind", "--prompt", "again"], option: "--prompt" },
  ])("$words stops because of $option", ({ words, option }) => {
    expect(() => parseCli(words)).toThrow(
      `bridge ${words[0]} does not take ${option}. Nothing was done.`,
    );
  });

  test.each([
    ["help", "--help"],
    ["help", "ask", "-h"],
  ])("%s %s shows help", (...words) => {
    expect(parseCli(words).command).toBe("help");
  });

  test("names every option the command does not take", () => {
    expect(() =>
      parseCli(["ask-series", "list.json", "--search", "--mode", "agent"]),
    ).toThrow("bridge ask-series does not take --search, --mode.");
  });

  test.each(commandsInHelp)(
    "%s takes every option its help names",
    (commandName) => {
      for (const option of listOptionsInHelp(commandName)) {
        // "file" is the projects action that takes --dry-run.
        const words = [commandName, "file", option, "words"];

        expect(() => parseCli(words)).not.toThrow();
      }
    },
  );

  test.each(commandsInHelp)(
    "%s takes the options every command takes",
    (commandName) => {
      const words = [
        commandName,
        "--json",
        "--show",
        "--repo",
        ".",
        "--debug-port",
        "9444",
        "--cdp-url",
        "http://127.0.0.1:9444",
        "--allow-secret-file",
      ];

      expect(parseCli(words).command).toBe(commandName);
    },
  );
});

describe("options a design action does not use", () => {
  test.each([
    {
      words: ["list", "--model", "Sonnet", "--reasoning", "Low"],
      refusal: "design list does not take --model, --reasoning.",
    },
    {
      words: ["open", "d1", "--file", "a.png"],
      refusal: "design open does not take --file.",
    },
    {
      words: ["export", "d1", "pdf", "out", "--timeout", "5"],
      refusal: "design export does not take --timeout.",
    },
  ])("$words stops before Chrome is used", async ({ words, refusal }) => {
    const command = parseCli(["design", ...words]);

    await expect(
      runDesignCommand(command.flags, command.positionals),
    ).rejects.toThrow(refusal);
    expect(callBackgroundChrome).not.toHaveBeenCalled();
  });
});

describe("options a Flow action does not use", () => {
  test.each([
    {
      words: ["add-to-scene", "clip-1", "--file", "a.png"],
      refusal: "flow add-to-scene does not take --file.",
    },
    {
      words: ["extend", "clip-1", "More waves"],
      refusal: "Nothing was changed. Use bridge flow add-to-scene <clip>",
    },
    {
      words: ["list-clips", "--out", "clips"],
      refusal: "flow list-clips does not take --out.",
    },
  ])("$words stops before Chrome is used", async ({ words, refusal }) => {
    const command = parseCli(["flow", ...words]);

    await expect(
      runFlowCommand(command.flags, command.positionals),
    ).rejects.toThrow(refusal);
    expect(callBackgroundChrome).not.toHaveBeenCalled();
  });
});
