// Appends each prompt and reply to one log the moment it happens.
// Inspect reads that log and can wait for the next line.

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isMissingFile } from "@/common/is-missing-file.ts";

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
  const logPath = getExchangeLogPath(repoRoot);

  await mkdir(dirname(logPath), { recursive: true });

  const line = `${JSON.stringify(exchange)}\n`;

  await appendFile(logPath, line, "utf8");
}

export async function getExchanges(repoRoot: string): Promise<ExchangeLine[]> {
  let exchangeLog = "";

  try {
    exchangeLog = await readFile(getExchangeLogPath(repoRoot), "utf8");
  } catch (error) {
    if (isMissingFile(error) == false) throw error;
  }

  const completeLines = listCompleteLines(exchangeLog);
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

function getExchangeLogPath(repoRoot: string): string {
  return join(repoRoot, ".bridge", "sessions", "exchanges.jsonl");
}

function listCompleteLines(exchangeLog: string): string[] {
  if (exchangeLog.length == 0) return [];

  const parts = exchangeLog.split("\n");

  // A finished line ends with a newline, so the last piece is empty.
  // A line still being written has no newline, so that piece is unfinished.
  parts.pop();

  return parts;
}

function parseExchangeLine(line: string): ExchangeLine | undefined {
  const parsed = parseLoggedLine(line);
  if (parsed == null) return undefined;

  const at = pickString(parsed, "at");
  const turnId = pickString(parsed, "turnId");
  const from = pickString(parsed, "from");
  const to = pickString(parsed, "to");
  const message = pickString(parsed, "text");

  if (
    at == null ||
    turnId == null ||
    from == null ||
    to == null ||
    message == null
  ) {
    return undefined;
  }

  const exchange: ExchangeLine = { at, turnId, from, to, text: message };
  const conversationId = pickString(parsed, "conversationId");

  if (conversationId != null && conversationId.length > 0) {
    exchange.conversationId = conversationId;
  }

  return exchange;
}

function parseLoggedLine(line: string): object | undefined {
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

  const pickedField: unknown = parsed[key as keyof typeof parsed];

  if (typeof pickedField != "string") return undefined;

  return pickedField;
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
