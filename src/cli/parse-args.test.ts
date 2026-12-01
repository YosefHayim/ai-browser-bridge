import { describe, expect, test } from "vitest";
import {
  parseCli,
  readInspectInvocation,
  readPromptInvocation,
  readQueryInvocation,
} from "./parse-args.ts";

describe("parseCli", () => {
  test("reads a command with flags", () => {
    const invocation = parseCli(["ask", "explain this", "--json"]);

    expect(invocation.command).toBe("ask");
    expect(invocation.flags.asJson).toBe(true);
  });

  test("fails loudly for an unknown command", () => {
    expect(() => parseCli(["nope"])).toThrow("Unknown or missing command");
  });

  test("reads a model, a reasoning level, and a plan", () => {
    const ask = parseCli([
      "ask",
      "--model",
      "North",
      "--reasoning",
      "High",
      "--conversation",
      "Bridge notes",
      "hello",
    ]);
    const plan = parseCli(["plan", "kept"]);

    expect(ask.flags.model).toBe("North");
    expect(ask.flags.reasoning).toBe("High");
    expect(ask.flags.conversation).toBe("Bridge notes");
    expect(plan.command).toBe("plan");
    expect(plan.positionals).toEqual(["kept"]);
  });

  test("reads a new Conversation and an existing one", () => {
    const fresh = parseCli(["ask", "--new", "hello"]);
    const continued = parseCli(["ask", "--conversation", "kept", "hello"]);

    expect(fresh.flags.startNew).toBe(true);
    expect(continued.flags.conversation).toBe("kept");
    expect(continued.flags.startNew).toBe(false);
  });
});

describe("readPromptInvocation", () => {
  test("joins positional words into a prompt", () => {
    const invocation = parseCli(["ask", "explain", "this"]);

    expect(readPromptInvocation(invocation)).toBe("explain this");
  });
});

describe("readQueryInvocation", () => {
  test("reads the fuzzy flag", () => {
    const invocation = parseCli(["conversations", "--fuzzy", "mcp"]);

    expect(readQueryInvocation(invocation)).toBe("mcp");
  });
});

describe("ask tools and project filing", () => {
  test("reads a file, the plus-menu tools, and a dry run", () => {
    const ask = parseCli([
      "ask",
      "--file",
      "/tmp/paper.txt",
      "--search",
      "--image",
      "--research",
      "hello",
    ]);
    const filing = parseCli([
      "projects",
      "file",
      "Bridge file desk",
      "--dry-run",
      "--scrolls",
      "40",
    ]);

    expect(ask.flags.file).toBe("/tmp/paper.txt");
    expect(ask.flags.search).toBe(true);
    expect(ask.flags.image).toBe(true);
    expect(ask.flags.research).toBe(true);
    expect(filing.command).toBe("projects");
    expect(filing.flags.dryRun).toBe(true);
    expect(filing.flags.scrolls).toBe("40");
    expect(filing.positionals).toEqual(["file", "Bridge file desk"]);
  });
});

describe("readInspectInvocation", () => {
  test("reads a conversation id, a local model, and follow", () => {
    const invocation = parseCli([
      "inspect",
      "kept",
      "--from",
      "opencode",
      "--follow",
    ]);

    expect(readInspectInvocation(invocation)).toBe("kept");
    expect(invocation.flags.from).toBe("opencode");
    expect(invocation.flags.follow).toBe(true);
  });

  test("rejects a local model typed as a second word", () => {
    const invocation = parseCli(["inspect", "kept", "opencode"]);

    expect(() => readInspectInvocation(invocation)).toThrow("--from");
  });
});
