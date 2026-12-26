import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { parseCli, pickHelpTopic, pickPromptInvocation } from "./parse-args.ts";

describe("parseCli", () => {
  test("reads a command with flags", () => {
    const invocation = parseCli(["ask", "explain this", "--json"]);

    expect(invocation.command).toBe("ask");
    expect(invocation.flags.asJson).toBe(true);
  });

  test("fails loudly for an unknown command and points to help", () => {
    expect(() => parseCli(["nope"])).toThrow("Unknown command");
    expect(() => parseCli(["nope"])).toThrow("Run bridge --help.");
  });

  test("points to help for an unknown flag", () => {
    expect(() => parseCli(["ask", "--nope"])).toThrow("Run bridge --help.");
  });

  test("asks for the full help with no command, --help, -h, or help", () => {
    for (const argv of [[], ["--help"], ["-h"], ["help"]]) {
      const invocation = parseCli(argv);

      expect(invocation.command).toBe("help");
      expect(pickHelpTopic(invocation.positionals)).toBeNull();
    }
  });

  test("asks for one command's help with --help or help <command>", () => {
    const flagHelp = parseCli(["ask", "--help", "hello"]);
    const wordHelp = parseCli(["help", "projects"]);

    expect(flagHelp.command).toBe("help");
    expect(pickHelpTopic(flagHelp.positionals)).toBe("ask");
    expect(pickHelpTopic(wordHelp.positionals)).toBe("projects");
  });

  test("refuses help for an unknown command", () => {
    const invocation = parseCli(["help", "nope"]);

    expect(() => pickHelpTopic(invocation.positionals)).toThrow(
      "Unknown command",
    );
  });

  test("reads a model, a reasoning level, and an ask-many list", () => {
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
    const askMany = parseCli(["ask-many", "list.json"]);

    expect(ask.flags.model).toBe("North");
    expect(ask.flags.reasoning).toBe("High");
    expect(ask.flags.conversation).toBe("Bridge notes");
    expect(askMany.command).toBe("ask-many");
    expect(askMany.positionals).toEqual(["list.json"]);
  });

  test("reads a new Conversation and an existing one", () => {
    const fresh = parseCli(["ask", "--new", "hello"]);
    const continued = parseCli(["ask", "--conversation", "kept", "hello"]);

    expect(fresh.flags.startNew).toBe(true);
    expect(continued.flags.conversation).toBe("kept");
    expect(continued.flags.startNew).toBe(false);
  });
});

describe("bridge Chrome commands", () => {
  test("reads chrome stop and cache prune with --confirm", () => {
    const chromeStop = parseCli(["chrome", "stop"]);
    const cachePrune = parseCli(["cache", "prune", "--confirm"]);
    const cacheDryRun = parseCli(["cache", "prune"]);

    expect(chromeStop.command).toBe("chrome");
    expect(chromeStop.positionals).toEqual(["stop"]);
    expect(cachePrune.command).toBe("cache");
    expect(cachePrune.positionals).toEqual(["prune"]);
    expect(cachePrune.flags.confirm).toBe(true);
    expect(cacheDryRun.flags.confirm).toBe(false);
  });
});

describe("--dry-run", () => {
  test("stops a command that would do the real work", () => {
    const realWork = [
      ["projects", "delete", "Bridge"],
      ["projects", "create", "Bridge"],
      ["projects", "rename", "Bridge", "Desk"],
      ["conversations", "archive", "chat-1"],
      ["design", "delete-project", "project-1"],
      ["flow", "delete-clip", "clip-1"],
      ["tasks", "create", "Digest", "tomorrow", "Send"],
    ];

    for (const commandWords of realWork) {
      expect(() => parseCli([...commandWords, "--dry-run"])).toThrow(
        "--dry-run only works with bridge projects file. Nothing was changed.",
      );
      expect(() => parseCli(["--dry-run", ...commandWords])).toThrow(
        "--dry-run only works with bridge projects file. Nothing was changed.",
      );
    }
  });

  test("still previews filing chats", () => {
    const filing = parseCli(["projects", "file", "--dry-run"]);

    expect(filing.flags.dryRun).toBe(true);
  });

  test("still shows help", () => {
    const help = parseCli(["projects", "--dry-run", "--help"]);

    expect(help.command).toBe("help");
  });
});

describe("pickPromptInvocation", () => {
  test("joins positional words into a prompt", () => {
    const invocation = parseCli(["ask", "explain", "this"]);

    expect(pickPromptInvocation(invocation)).toBe("explain this");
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
    expect(ask.flags.file).toEqual([resolve("a.txt"), resolve("b.txt")]);
  });

  test("reads a relative file from the folder the user is in", () => {
    const ask = parseCli(["ask", "--file", "./notes.txt", "hello"]);

    expect(ask.flags.file).toEqual([join(process.cwd(), "notes.txt")]);
  });
});

describe("parseCli secret files", () => {
  test("refuses secret files unless --allow-secret-file is passed", () => {
    expect(parseCli(["ask", "hi"]).flags.allowSecretFile).toBe(false);
    expect(
      parseCli(["ask", "hi", "--allow-secret-file"]).flags.allowSecretFile,
    ).toBe(true);
  });
});
