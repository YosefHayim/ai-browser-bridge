// Appends each prompt and reply to one log the moment it happens.
// Inspect reads that log and can wait for the next line.

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { isMissingFile } from "@/is-missing-file.ts";

export interface ExchangeLine {
  at: string;
  turnId: string;
  conversationId?: string;
  from: string;
  to: string;
  text: string;
}

const pollWaitMs = 200;

export async function appendExchange(
  repoRoot: string,
  exchange: ExchangeLine,
): Promise<void> {
  const sessionDirectory = join(repoRoot, ".bridge", "sessions");

  await mkdir(sessionDirectory, { recursive: true });

  const line = `${JSON.stringify(exchange)}\n`;

  await appendFile(join(sessionDirectory, "exchanges.jsonl"), line, "utf8");
}

export async function getExchanges(repoRoot: string): Promise<ExchangeLine[]> {
  const exchangeText = await getExchangeLog(repoRoot);
  const completeLines = splitCompleteLines(exchangeText);
  const exchanges: ExchangeLine[] = [];

  for (const line of completeLines) {
    const exchange = parseExchangeLine(line);

    if (exchange != null) exchanges.push(exchange);
  }

  return exchanges;
}

export class ExchangeTail {
  private readonly repoRoot: string;
  private seenLines: number;

  constructor(repoRoot: string, seenLineCount: number) {
    this.repoRoot = repoRoot;
    this.seenLines = seenLineCount;
  }

  async getNew(signal: AbortSignal): Promise<ExchangeLine[]> {
    while (signal.aborted == false) {
      const exchanges = await getExchanges(this.repoRoot);

      if (exchanges.length < this.seenLines) this.seenLines = exchanges.length;

      const freshExchanges = exchanges.slice(this.seenLines);

      this.seenLines = exchanges.length;

      if (freshExchanges.length > 0) return freshExchanges;
      if (signal.aborted) return [];

      await waitForPoll(signal);
    }

    return [];
  }
}

async function getExchangeLog(repoRoot: string): Promise<string> {
  try {
    return await readFile(getExchangeLogPath(repoRoot), "utf8");
  } catch (error) {
    if (isMissingFile(error)) return "";
    throw error;
  }
}

function getExchangeLogPath(repoRoot: string): string {
  return join(repoRoot, ".bridge", "sessions", "exchanges.jsonl");
}

function splitCompleteLines(exchangeText: string): string[] {
  if (exchangeText.length == 0) return [];

  const parts = exchangeText.split("\n");
  const endsWithNewline = exchangeText.endsWith("\n");

  if (endsWithNewline) parts.pop();
  if (endsWithNewline == false) parts.pop();

  return parts;
}

function parseExchangeLine(line: string): ExchangeLine | undefined {
  const parsed = parseJsonObject(line);
  if (parsed == null) return undefined;

  const at = pickString(parsed, "at");
  const turnId = pickString(parsed, "turnId");
  const from = pickString(parsed, "from");
  const to = pickString(parsed, "to");
  const text = pickString(parsed, "text");

  if (
    at == null ||
    turnId == null ||
    from == null ||
    to == null ||
    text == null
  ) {
    return undefined;
  }

  const exchange: ExchangeLine = { at, turnId, from, to, text };
  const conversationId = pickString(parsed, "conversationId");

  if (conversationId != null && conversationId.length > 0) {
    exchange.conversationId = conversationId;
  }

  return exchange;
}

function parseJsonObject(line: string): object | undefined {
  try {
    const parsed: unknown = JSON.parse(line);

    if (typeof parsed != "object" || parsed == null) return undefined;

    return parsed;
  } catch {
    return undefined;
  }
}

function pickString(parsed: object, key: string): string | undefined {
  if (key in parsed == false) return undefined;

  const value: unknown = parsed[key as keyof typeof parsed];

  if (typeof value != "string") return undefined;

  return value;
}

function waitForPoll(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();

  return new Promise(function startPollWait(resolve) {
    const timer = setTimeout(finish, pollWaitMs);

    signal.addEventListener("abort", finish, { once: true });

    function finish(): void {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
  });
}
