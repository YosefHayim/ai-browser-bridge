import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { appendExchange, type ExchangeLine } from "@/chat/exchange-log.ts";
import type { CliOptionValues } from "../parse-args.ts";
import {
  advanceInspectTail,
  describeInspect,
  type InspectTail,
  pickExchanges,
  runInspect,
} from "./inspect.ts";

describe("inspect", () => {
  test("shows the latest conversation, including a prompt saved before it had an id", () => {
    const exchanges = [
      createInspectExchange({
        turnId: "older",
        conversationId: "old",
        from: "grok",
        text: "old prompt",
      }),
      createInspectExchange({
        at: "2026-12-01T00:00:02.000Z",
        turnId: "kept-turn",
        from: "opencode",
        text: "summarize this branch",
      }),
      createInspectExchange({
        at: "2026-12-01T00:00:03.000Z",
        turnId: "kept-turn",
        conversationId: "kept",
        from: "chatgpt",
        to: "opencode",
        text: "The branch is two commits ahead.",
      }),
    ];
    const picked = pickExchanges(exchanges, {});
    const printedInspect = describeInspect(
      picked,
      createFilledInspectTail(picked, {}),
    );

    expect(printedInspect).toBe(
      [
        "conversation kept",
        "",
        "browser thread 53 characters",
        "latest local prompt 21 characters",
        "",
        "Opencode:",
        "",
        "summarize this branch",
        "",
        "ChatGPT:",
        "",
        "The branch is two commits ahead.",
        "",
      ].join("\n"),
    );
  });

  test("prints the terminal as Agent and hides the glued page label", () => {
    const exchanges = [
      createInspectExchange({
        from: "terminal",
        text: "Reply with the single word pong.",
      }),
      createInspectExchange({
        at: "2026-12-01T00:00:02.000Z",
        conversationId: "kept",
        from: "chatgpt",
        to: "terminal",
        text: "ChatGPT said:ChatGPTpong",
      }),
    ];
    const picked = pickExchanges(exchanges, {});
    const printedInspect = describeInspect(
      picked,
      createFilledInspectTail(picked, {}),
    );

    expect(printedInspect).toContain(
      "Agent:\n\nReply with the single word pong.",
    );
    expect(printedInspect).toContain("ChatGPT:\n\npong");
    expect(printedInspect).not.toContain("ChatGPT said:");
  });

  test("keeps one local model and one conversation", () => {
    const exchanges = [
      createInspectExchange({
        turnId: "kept-turn",
        conversationId: "kept",
        from: "opencode",
        text: "from opencode",
      }),
      createInspectExchange({
        at: "2026-12-01T00:00:02.000Z",
        turnId: "kept-turn",
        conversationId: "kept",
        from: "chatgpt",
        to: "opencode",
        text: "back",
      }),
      createInspectExchange({
        at: "2026-12-01T00:00:03.000Z",
        turnId: "other-turn",
        conversationId: "kept",
        from: "grok",
        text: "from grok",
      }),
      createInspectExchange({
        at: "2026-12-01T00:00:04.000Z",
        turnId: "fresh-turn",
        conversationId: "fresh",
        from: "opencode",
        text: "other conversation",
      }),
    ];

    const picked = pickExchanges(exchanges, {
      conversationId: "kept",
      from: "opencode",
    });

    expect(picked.map(pickExchangeWords)).toEqual(["from opencode", "back"]);
  });

  test("prints a saved conversation from the repo log", async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), "bridge-inspect-"));
    const written: string[] = [];
    const write = process.stdout.write;

    try {
      await appendExchange(
        repoRoot,
        createInspectExchange({ text: "summarize this branch" }),
      );
      await appendExchange(
        repoRoot,
        createInspectExchange({
          at: "2026-12-01T00:00:02.000Z",
          from: "chatgpt",
          to: "opencode",
          conversationId: "kept",
          text: "The branch is two commits ahead.",
        }),
      );
      process.stdout.write = function capture(chunk): boolean {
        written.push(String(chunk));
        return true;
      };

      await runInspect(createInspectFlags(repoRoot), undefined);
      expect(written.join("")).toContain("Opencode:\n\nsummarize this branch");
    } finally {
      process.stdout.write = write;
      await rm(repoRoot, { recursive: true, force: true });
    }
  });

  test("holds a prompt with no id until the reply names the pinned conversation", () => {
    const tail: InspectTail = {
      conversationId: "kept",
      pinned: true,
      turnIds: [],
      held: [],
    };
    const prompt = createInspectExchange({ text: "summarize this branch" });
    const held = advanceInspectTail(tail, prompt);
    const reply = createInspectExchange({
      at: "2026-12-01T00:00:02.000Z",
      from: "chatgpt",
      to: "opencode",
      conversationId: "kept",
      text: "ahead",
    });
    const settled = advanceInspectTail(held.tail, reply);

    expect(held.ready).toEqual([]);
    expect(settled.ready.map(pickExchangeWords)).toEqual([
      "summarize this branch",
      "ahead",
    ]);
  });

  test("prints an in-flight prompt immediately when no conversation is pinned", () => {
    const tail: InspectTail = { pinned: false, turnIds: [], held: [] };
    const prompt = createInspectExchange({ text: "summarize this branch" });
    const shown = advanceInspectTail(tail, prompt);
    const reply = createInspectExchange({
      at: "2026-12-01T00:00:02.000Z",
      from: "chatgpt",
      to: "opencode",
      conversationId: "kept",
      text: "ahead",
    });
    const settled = advanceInspectTail(shown.tail, reply);

    expect(shown.ready.map(pickExchangeWords)).toEqual([
      "summarize this branch",
    ]);
    expect(settled.ready.map(pickExchangeWords)).toEqual(["ahead"]);
    expect(settled.tail.conversationId).toBe("kept");
  });
});

function createInspectExchange(overrides: Partial<ExchangeLine>): ExchangeLine {
  return {
    at: "2026-12-01T00:00:01.000Z",
    turnId: "kept-turn",
    from: "opencode",
    to: "chatgpt",
    text: "hello",
    ...overrides,
  };
}

function createFilledInspectTail(
  picked: ExchangeLine[],
  filter: { conversationId?: string },
): InspectTail {
  const turnIds: string[] = [];
  for (const line of picked) {
    if (turnIds.includes(line.turnId) == false) turnIds.push(line.turnId);
  }

  const tail: InspectTail = {
    pinned: filter.conversationId != null,
    turnIds,
    held: [],
  };
  const conversationId = filter.conversationId ?? picked.at(-1)?.conversationId;
  if (conversationId != null) tail.conversationId = conversationId;

  return tail;
}

function createInspectFlags(repo: string): CliOptionValues {
  return { asJson: false, startNew: false, follow: false, repo };
}

function pickExchangeWords(line: ExchangeLine): string {
  return line.text;
}
