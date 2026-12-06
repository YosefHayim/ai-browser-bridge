import { appendFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { appendExchange, ExchangeTail, getExchanges } from "./exchange-log.ts";

describe("exchange log", () => {
  test("keeps a prompt that is still being written, then returns it when the line finishes", async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), "bridge-exchange-"));
    const exchangePath = join(
      repoRoot,
      ".bridge",
      "sessions",
      "exchanges.jsonl",
    );
    const line = JSON.stringify({
      at: "2026-12-01T00:00:00.000Z",
      turnId: "turn-1",
      from: "terminal",
      to: "chatgpt",
      text: "hello",
    });

    try {
      await mkdir(join(repoRoot, ".bridge", "sessions"), { recursive: true });
      await appendFile(exchangePath, line.slice(0, 12), "utf8");
      expect(await getExchanges(repoRoot)).toEqual([]);

      await appendFile(exchangePath, `${line.slice(12)}\nnot-json\n`, "utf8");
      const exchanges = await getExchanges(repoRoot);
      expect(exchanges.map(pickExchangeWords)).toEqual(["hello"]);
    } finally {
      await rm(repoRoot, { recursive: true, force: true });
    }
  });

  test("reports a line that arrives after the tail starts", async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), "bridge-exchange-"));
    const controller = new AbortController();

    try {
      await appendExchange(repoRoot, {
        at: "2026-12-01T00:00:00.000Z",
        turnId: "turn-1",
        from: "terminal",
        to: "chatgpt",
        text: "already there",
      });
      const seenLineCount = (await getExchanges(repoRoot)).length;
      const exchangeTail = new ExchangeTail(repoRoot, seenLineCount);
      const pending = exchangeTail.getNew(controller.signal);

      await appendExchange(repoRoot, {
        at: "2026-12-01T00:00:01.000Z",
        turnId: "turn-2",
        conversationId: "kept",
        from: "chatgpt",
        to: "terminal",
        text: "now",
      });
      const fresh = await pending;

      expect(fresh.map(pickExchangeWords)).toEqual(["now"]);
    } finally {
      controller.abort();
      await rm(repoRoot, { recursive: true, force: true });
    }
  });
});

function pickExchangeWords(exchange: { text: string }): string {
  return exchange.text;
}
