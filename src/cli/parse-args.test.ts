import { describe, expect, test } from "vitest";
import {
  parseCli,
  pickInspectInvocation,
  pickPromptInvocation,
  pickQueryInvocation,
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

describe("pickPromptInvocation", () => {
  test("joins positional words into a prompt", () => {
    const invocation = parseCli(["ask", "explain", "this"]);

    expect(pickPromptInvocation(invocation)).toBe("explain this");
  });
});

describe("pickQueryInvocation", () => {
  test("reads the fuzzy flag", () => {
    const invocation = parseCli(["conversations", "--fuzzy", "mcp"]);

    expect(pickQueryInvocation(invocation)).toBe("mcp");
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

    expect(ask.flags.file).toEqual(["/tmp/paper.txt"]);
    expect(ask.flags.stop).toBe(false);
    expect(ask.flags.search).toBe(true);
    expect(ask.flags.image).toBe(true);
    expect(ask.flags.research).toBe(true);
    expect(filing.command).toBe("projects");
    expect(filing.flags.dryRun).toBe(true);
    expect(filing.flags.scrolls).toBe("40");
    expect(filing.positionals).toEqual(["file", "Bridge file desk"]);
  });

  test("reads flow, design, and the desk commands", () => {
    const studio = parseCli([
      "flow",
      "generate",
      "a",
      "wave",
      "--file",
      "/tmp/start.png",
    ]);
    const canvas = parseCli([
      "design",
      "choose-model",
      "Opus",
      "--effort",
      "high",
      "--prompt",
      "Make a board",
    ]);
    const tasks = parseCli(["tasks", "create", "Digest", "tomorrow", "Send"]);

    expect(studio.command).toBe("flow");
    expect(studio.positionals).toEqual(["generate", "a", "wave"]);
    expect(studio.flags.file).toEqual(["/tmp/start.png"]);
    expect(canvas.command).toBe("design");
    expect(canvas.flags.effort).toBe("high");
    expect(canvas.flags.prompt).toBe("Make a board");
    expect(
      parseCli([
        "design",
        "create",
        "Deck",
        "--template",
        "Slides",
        "--out",
        "/tmp/clips",
      ]).flags.template,
    ).toBe("Slides");
    expect(
      parseCli(["flow", "generate", "wave", "--out", "/tmp/clips"]).flags.out,
    ).toBe("/tmp/clips");
    expect(tasks.command).toBe("tasks");
    expect(tasks.positionals).toEqual(["create", "Digest", "tomorrow", "Send"]);
    expect(parseCli(["download", "wait", "2"]).command).toBe("download");
    expect(parseCli(["rewind"]).command).toBe("rewind");
    expect(parseCli(["connector", "Drive"]).positionals).toEqual(["Drive"]);
  });

  test("reads a stop, a mode, and several files", () => {
    const ask = parseCli([
      "ask",
      "--stop",
      "--mode",
      "battle",
      "--file",
      "a.txt",
      "--file",
      "b.txt",
      "hello",
    ]);

    expect(ask.flags.stop).toBe(true);
    expect(ask.flags.mode).toBe("battle");
    expect(ask.flags.file).toEqual(["a.txt", "b.txt"]);
  });
});

describe("pickInspectInvocation", () => {
  test("reads a conversation id, a local model, and follow", () => {
    const invocation = parseCli([
      "inspect",
      "kept",
      "--from",
      "opencode",
      "--follow",
    ]);

    expect(pickInspectInvocation(invocation)).toBe("kept");
    expect(invocation.flags.from).toBe("opencode");
    expect(invocation.flags.follow).toBe(true);
  });

  test("rejects a local model typed as a second word", () => {
    const invocation = parseCli(["inspect", "kept", "opencode"]);

    expect(() => pickInspectInvocation(invocation)).toThrow("--from");
  });
});
