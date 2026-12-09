import { describe, expect, test } from "vitest";
import { getBridgeHelp, getCommandHelp } from "./command-help.ts";

describe("getBridgeHelp", () => {
  test("lists every command with its summary", () => {
    const help = getBridgeHelp();

    expect(help).toContain("Usage: bridge <command> [flags]");
    expect(help).toContain("ask-many");
    expect(help).toContain("ask-series");
    expect(help).toContain("Send a prompt and print the newest reply.");
    expect(help).toContain("--help, -h");
  });
});

describe("getCommandHelp", () => {
  test("prints the usage lines of one command", () => {
    const help = getCommandHelp("projects");

    expect(help).toContain("List, create, rename, and file ChatGPT projects.");
    expect(help).toContain("  bridge projects create <name>");
  });
});

describe("getCommandHelp thread", () => {
  test("shows how to save the newest answer", () => {
    const help = getCommandHelp("thread");

    expect(help).toContain("--last [--out <file>]");
    expect(help).toContain("--markdown");
  });
});

describe("getCommandHelp dot", () => {
  test("lists every dot action and the ask --dot flags", () => {
    const dotHelp = getCommandHelp("dot");
    const askHelp = getCommandHelp("ask");

    for (const action of ["add", "wait", "list", "resume", "remove", "clear"]) {
      expect(dotHelp).toContain(`bridge dot ${action}`);
    }

    expect(askHelp).toContain("--dot");
    expect(askHelp).not.toContain("8 seconds");
    expect(askHelp).not.toContain("quiet");
  });
});
