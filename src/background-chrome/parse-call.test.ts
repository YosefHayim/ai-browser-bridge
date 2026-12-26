import { describe, expect, test } from "vitest";
import { parseBackgroundChromeCall } from "@/background-chrome/parse-call.ts";

describe("parseBackgroundChromeCall", () => {
  test("reads a project file and the ask tools", () => {
    const filing = parseBackgroundChromeCall(
      JSON.stringify({
        kind: "projects",
        action: {
          name: "file",
          title: "Bridge file desk",
          dryRun: true,
        },
      }),
    );
    const ask = parseBackgroundChromeCall(
      JSON.stringify({
        kind: "ask",
        address: { debugPort: 9222 },
        ask: {
          prompt: "hello",
          target: {
            tools: {
              search: true,
              image: false,
              research: false,
              filePaths: ["/tmp/paper.txt"],
            },
          },
          limits: { startNew: true },
        },
      }),
    );

    expect(filing.kind).toBe("projects");
    expect(filing).toHaveProperty("action", {
      name: "file",
      title: "Bridge file desk",
      dryRun: true,
      scrolls: 80,
    });
    expect(ask.address.debugPort).toBe(9222);
    expect(ask.address.provider).toBeUndefined();

    const claude = parseBackgroundChromeCall(
      JSON.stringify({
        kind: "thread",
        address: { provider: "claude" },
        query: "kept",
      }),
    );

    expect(claude.address.provider).toBe("claude");
    expect(claude).toHaveProperty("query", "kept");
    expect(ask).toHaveProperty("ask.target.tools", {
      search: true,
      image: false,
      research: false,
      filePaths: ["/tmp/paper.txt"],
    });

    const desk = parseBackgroundChromeCall(
      JSON.stringify({
        kind: "desk",
        deskWords: ["list-loose"],
      }),
    );
    const studio = parseBackgroundChromeCall(
      JSON.stringify({
        kind: "flow",
        flowWords: ["list-clips"],
      }),
    );
    const canvas = parseBackgroundChromeCall(
      JSON.stringify({
        kind: "design",
        designWords: ["create", "Board"],
        designModel: "Sonnet",
        designReasoning: "Low",
        filePaths: ["/tmp/sketch.png"],
        replyTimeoutMs: 60_000,
      }),
    );

    expect(desk).toHaveProperty("deskAction", { name: "list-loose" });
    expect(studio).toHaveProperty("flowAction", { name: "list-clips" });
    expect(canvas).toHaveProperty("designAction", {
      name: "create",
      prompt: "Board",
      turn: {
        model: "Sonnet",
        reasoning: "Low",
        filePaths: ["/tmp/sketch.png"],
        replyTimeoutMs: 60_000,
      },
    });
  });
});

describe("parseBackgroundChromeCall retry", () => {
  const savedChatId = "6a1f0c3e-1b2c-4d5e-8f90-123456789abc";

  test("reads the conversation id and the reply timeout", () => {
    const retryCall = parseBackgroundChromeCall(
      JSON.stringify({
        kind: "retry",
        address: {},
        query: savedChatId,
        replyTimeoutMs: 60_000,
      }),
    );

    expect(retryCall).toEqual({
      kind: "retry",
      address: {},
      conversationId: savedChatId,
      replyTimeoutMs: 60_000,
    });
  });

  test("refuses a retry without one whole conversation id", () => {
    const refusedQueries = [
      "",
      "  ",
      "local-chatgpt",
      "../x",
      savedChatId.toUpperCase(),
      42,
      null,
    ];

    for (const refusedQuery of refusedQueries) {
      const retryLine = JSON.stringify({
        kind: "retry",
        address: {},
        query: refusedQuery,
      });

      expect(() => parseBackgroundChromeCall(retryLine)).toThrow(
        "Background Chrome process received a retry without a conversation id.",
      );
    }
  });
});

describe("parseBackgroundChromeCall reply-status", () => {
  const savedChatId = "6a1f0c3e-1b2c-4d5e-8f90-123456789abc";

  test("reads the conversation id of a wait", () => {
    const waitCall = parseBackgroundChromeCall(
      JSON.stringify({ kind: "reply-status", address: {}, query: savedChatId }),
    );

    expect(waitCall).toEqual({
      kind: "reply-status",
      address: {},
      conversationId: savedChatId,
    });
  });

  test("refuses a wait without one whole conversation id", () => {
    const refusedQueries = [
      "",
      "  ",
      "local-chatgpt",
      "../x",
      savedChatId.toUpperCase(),
      42,
      null,
    ];

    for (const refusedQuery of refusedQueries) {
      const waitLine = JSON.stringify({
        kind: "reply-status",
        address: {},
        query: refusedQuery,
      });

      expect(() => parseBackgroundChromeCall(waitLine)).toThrow(
        "Background Chrome process received a wait without a conversation id.",
      );
    }
  });
});

describe("parseBackgroundChromeCall dot", () => {
  test("reads a Dot queue call with the Chrome address", () => {
    const dotCall = parseBackgroundChromeCall(
      JSON.stringify({
        kind: "dot",
        address: { debugPort: 9333, provider: "chatgpt" },
        dot: { name: "add", prompt: "Check the mail." },
      }),
    );

    expect(dotCall.kind).toBe("dot");
    expect(dotCall.address).toEqual({ debugPort: 9333, provider: "chatgpt" });
    expect(dotCall).toHaveProperty("dot", {
      name: "add",
      prompt: "Check the mail.",
    });
  });

  test.each([
    ["a path as the task id", { name: "status", task: "../../x" }],
    ["no action", undefined],
    ["an unknown action", { name: "explode" }],
  ])("refuses a Dot call with %s", (_caseName, badAction) => {
    const dotLine = JSON.stringify({
      kind: "dot",
      address: {},
      dot: badAction,
    });

    expect(() => parseBackgroundChromeCall(dotLine)).toThrow();
  });

  test("refuses a Dot call that names a Chrome that is not on this computer", () => {
    const dotLine = JSON.stringify({
      kind: "dot",
      address: { cdpUrl: "http://example.com:9333" },
      dot: { name: "list" },
    });

    expect(() => parseBackgroundChromeCall(dotLine)).toThrow(
      "not on this computer",
    );
  });
});
