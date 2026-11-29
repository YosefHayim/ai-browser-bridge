import { describe, expect, test } from "vitest";
import { parseCli, readPromptInvocation, readQueryInvocation } from "./parse-args.ts";

describe("parseCli", () => {
  test("reads a command with flags", () => {
    const invocation = parseCli(["ask", "explain this", "--json"]);

    expect(invocation.command).toBe("ask");
    expect(invocation.flags.asJson).toBe(true);
  });

  test("fails loudly for an unknown command", () => {
    expect(() => parseCli(["nope"])).toThrow(/Unknown or missing command/);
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
