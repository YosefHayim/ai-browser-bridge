// Prints a saved conversation between ChatGPT and a local agent.
// Each speaker is its own block, with a blank line after the name and between turns.

import { readConversationIdFromUrl } from "@/chat/remembered-conversation.ts";
import type { ExchangeLine } from "@/exchange-log.ts";
import { ExchangeTail, readExchanges } from "@/exchange-log.ts";
import { readSettings } from "@/settings.ts";
import type { CliOptionValues } from "../parse-args.ts";

export interface InspectFilter {
  conversationId?: string;
  from?: string;
}

export interface TailState {
  conversationId?: string;
  pinned: boolean;
  from?: string;
  turnIds: string[];
  held: ExchangeLine[];
}

export async function runInspect(
  flags: CliOptionValues,
  requestedConversation: string | undefined,
): Promise<void> {
  const settings = await readSettings(flags);
  const filter = readInspectFilter(flags, requestedConversation);
  const exchanges = await readExchanges(settings.repoPath);
  const picked = pickExchanges(exchanges, filter);
  const tail = createTailState(exchanges, picked, filter);

  if (flags.follow == false) {
    process.stdout.write(renderSnapshot(exchanges, picked, tail, flags.asJson));
    return;
  }

  if (flags.asJson) {
    for (const exchange of picked) console.log(JSON.stringify(exchange));
  }
  if (flags.asJson == false && picked.length > 0)
    process.stdout.write(renderInspect(picked, tail));

  const controller = new AbortController();
  process.once("SIGINT", stopTail);
  let shownHeader: string | undefined;

  if (picked.length > 0) {
    shownHeader = "new";

    if (tail.conversationId != null) shownHeader = tail.conversationId;
  }

  await followMatching(
    settings.repoPath,
    exchanges.length,
    tail,
    flags.asJson,
    shownHeader,
    controller.signal,
  );

  function stopTail(): void {
    controller.abort();
  }
}

export function pickExchanges(
  exchanges: ExchangeLine[],
  filter: InspectFilter,
): ExchangeLine[] {
  const pinned =
    filter.conversationId != null && filter.conversationId.length > 0;
  var conversationId = latestConversationId(exchanges);

  if (pinned) conversationId = filter.conversationId;

  const selected = selectConversation(exchanges, conversationId);
  var withInFlight = selected;

  if (pinned == false) withInFlight = mergeInFlight(exchanges, selected);

  return filterSpeaker(withInFlight, filter.from);
}

export function stepTail(
  state: TailState,
  exchange: ExchangeLine,
): { state: TailState; ready: ExchangeLine[] } {
  const isChosenSpeaker = isForSpeaker(exchange, state.from);

  if (isChosenSpeaker == false) {
    return { state: dropHeldTurn(state, exchange), ready: [] };
  }

  const isInFlight = exchange.conversationId == null;

  if (
    isInFlight &&
    state.pinned &&
    state.turnIds.includes(exchange.turnId) == false
  ) {
    return { state: { ...state, held: [...state.held, exchange] }, ready: [] };
  }

  if (isInFlight) return acceptExchange(state, exchange, state.conversationId);

  const isSameConversation =
    state.conversationId == null ||
    exchange.conversationId == state.conversationId;

  if (isSameConversation) {
    return acceptExchange(
      state,
      exchange,
      state.conversationId ?? exchange.conversationId,
    );
  }

  const turnAlreadyShown = state.turnIds.includes(exchange.turnId);

  if (turnAlreadyShown && state.pinned == false) {
    return acceptExchange(state, exchange, exchange.conversationId);
  }

  return { state: dropHeldTurn(state, exchange), ready: [] };
}

export function renderInspect(
  exchanges: ExchangeLine[],
  tail: TailState,
): string {
  if (exchanges.length == 0) return "No conversation yet.\n";

  let headerId = tail.conversationId;

  if (headerId == null) headerId = "new";

  return `conversation ${headerId}\n\n${describeThreadSize(exchanges)}${exchanges.map(formatExchange).join("")}`;
}

function createTailState(
  exchanges: ExchangeLine[],
  picked: ExchangeLine[],
  filter: InspectFilter,
): TailState {
  const pinned =
    filter.conversationId != null && filter.conversationId.length > 0;
  const turnIds: string[] = [];
  for (const exchange of picked) {
    if (turnIds.includes(exchange.turnId) == false)
      turnIds.push(exchange.turnId);
  }

  const tail: TailState = {
    pinned,
    turnIds,
    held: [],
  };

  if (pinned) tail.held = listOpenPrompts(exchanges, picked);

  let conversationId = latestConversationId(exchanges);

  if (pinned) conversationId = filter.conversationId;
  if (conversationId != null) tail.conversationId = conversationId;
  if (filter.from != null) tail.from = filter.from;

  return tail;
}

async function followMatching(
  repoRoot: string,
  seenLineCount: number,
  tail: TailState,
  asJson: boolean,
  shownHeader: string | undefined,
  signal: AbortSignal,
): Promise<void> {
  var state = tail;
  var header = shownHeader;
  const exchangeTail = new ExchangeTail(repoRoot, seenLineCount);

  while (signal.aborted == false) {
    const freshExchanges = await exchangeTail.readNew(signal);

    for (const exchange of freshExchanges) {
      const step = stepTail(state, exchange);

      state = step.state;

      const nextHeader = state.conversationId ?? header ?? "new";

      for (const ready of step.ready) {
        writeReadyExchange(ready, nextHeader, asJson, header);
        header = nextHeader;
      }
    }
  }
}

function writeReadyExchange(
  exchange: ExchangeLine,
  header: string,
  asJson: boolean,
  shownHeader: string | undefined,
): void {
  if (asJson) {
    console.log(JSON.stringify(exchange));
    return;
  }

  if (header != shownHeader) process.stdout.write(`conversation ${header}\n`);

  process.stdout.write(formatExchange(exchange));
}

function renderSnapshot(
  exchanges: ExchangeLine[],
  picked: ExchangeLine[],
  tail: TailState,
  asJson: boolean,
): string {
  if (picked.length == 0) {
    if (exchanges.length == 0) return "No conversation yet.\n";
    return "No matching turns.\n";
  }

  if (asJson) return renderInspectJson(picked);

  return renderInspect(picked, tail);
}

function readInspectFilter(
  flags: CliOptionValues,
  requestedConversation: string | undefined,
): InspectFilter {
  const filter: InspectFilter = {};
  const conversationId = readRequestedConversation(requestedConversation);
  const from = readRequestedSpeaker(flags.from);
  if (conversationId != null) filter.conversationId = conversationId;
  if (from != null) filter.from = from;

  return filter;
}

function readRequestedConversation(
  candidate: string | undefined,
): string | undefined {
  if (candidate == null || candidate.length == 0) return undefined;

  return readConversationIdFromUrl(candidate) ?? candidate;
}

function readRequestedSpeaker(
  candidate: string | undefined,
): string | undefined {
  if (candidate == null) return undefined;

  const speaker = candidate.trim();
  if (speaker.length == 0) return undefined;

  return speaker;
}

function selectConversation(
  exchanges: ExchangeLine[],
  conversationId: string | undefined,
): ExchangeLine[] {
  if (conversationId == null || conversationId.length == 0) return [];

  const turnIds = new Set<string>();
  for (const exchange of exchanges) {
    if (exchange.conversationId == conversationId) turnIds.add(exchange.turnId);
  }

  return exchanges.filter(function belongs(exchange) {
    if (exchange.conversationId == conversationId) return true;
    if (exchange.conversationId != null) return false;

    return turnIds.has(exchange.turnId);
  });
}

function mergeInFlight(
  exchanges: ExchangeLine[],
  selected: ExchangeLine[],
): ExchangeLine[] {
  const openPrompts = listOpenPrompts(exchanges, selected);
  const chosen = new Set([...selected, ...openPrompts]);

  return exchanges.filter(function isChosen(exchange) {
    return chosen.has(exchange);
  });
}

function listOpenPrompts(
  exchanges: ExchangeLine[],
  selected: ExchangeLine[],
): ExchangeLine[] {
  const selectedLines = new Set(selected);
  const completedTurns = new Set<string>();
  for (const exchange of exchanges) {
    if (exchange.conversationId != null) completedTurns.add(exchange.turnId);
  }

  return exchanges.filter(function isOpen(exchange) {
    if (exchange.conversationId != null) return false;
    if (selectedLines.has(exchange)) return false;

    return completedTurns.has(exchange.turnId) == false;
  });
}

function filterSpeaker(
  exchanges: ExchangeLine[],
  from: string | undefined,
): ExchangeLine[] {
  if (from == null) return exchanges;

  const speaker = from.toLowerCase();
  const turnIds = new Set<string>();
  for (const exchange of exchanges) {
    if (localSpeaker(exchange).toLowerCase() == speaker)
      turnIds.add(exchange.turnId);
  }

  return exchanges.filter(function matches(exchange) {
    return turnIds.has(exchange.turnId);
  });
}

function latestConversationId(exchanges: ExchangeLine[]): string | undefined {
  let index = exchanges.length - 1;

  while (index >= 0) {
    const exchange = exchanges[index];

    index -= 1;

    if (exchange == null) continue;

    const conversationId = exchange.conversationId;

    if (conversationId != null && conversationId.length > 0) {
      return conversationId;
    }
  }

  return undefined;
}

function acceptExchange(
  state: TailState,
  exchange: ExchangeLine,
  conversationId: string | undefined,
): { state: TailState; ready: ExchangeLine[] } {
  const heldForTurn = state.held.filter(function sameTurn(held) {
    return held.turnId == exchange.turnId;
  });
  const heldRest = state.held.filter(function otherTurn(held) {
    return held.turnId != exchange.turnId;
  });
  let turnIds = state.turnIds;

  if (state.turnIds.includes(exchange.turnId) == false) {
    turnIds = [...state.turnIds, exchange.turnId];
  }

  const nextState: TailState = { ...state, turnIds, held: heldRest };
  if (conversationId != null) nextState.conversationId = conversationId;
  else delete nextState.conversationId;

  return {
    state: nextState,
    ready: [...heldForTurn, exchange],
  };
}

function dropHeldTurn(state: TailState, exchange: ExchangeLine): TailState {
  if (exchange.conversationId == null) return state;

  return {
    ...state,
    held: state.held.filter(function otherTurn(held) {
      return held.turnId != exchange.turnId;
    }),
  };
}

function isForSpeaker(
  exchange: ExchangeLine,
  from: string | undefined,
): boolean {
  if (from == null) return true;

  return localSpeaker(exchange).toLowerCase() == from.toLowerCase();
}

function localSpeaker(exchange: ExchangeLine): string {
  if (isBrowserSide(exchange.from)) return exchange.to;

  return exchange.from;
}

function describeThreadSize(exchanges: ExchangeLine[]): string {
  var threadCharacters = 0;
  var promptCharacters = 0;

  for (const exchange of exchanges) {
    threadCharacters += exchange.text.length;
  }

  const latestPrompt = latestLocalPrompt(exchanges);

  if (latestPrompt != null) promptCharacters = latestPrompt.text.length;

  return `browser thread ${threadCharacters} characters\nlatest local prompt ${promptCharacters} characters\n`;
}

function latestLocalPrompt(
  exchanges: ExchangeLine[],
): ExchangeLine | undefined {
  let index = exchanges.length - 1;

  while (index >= 0) {
    const exchange = exchanges[index];

    index -= 1;

    if (exchange == null) continue;
    if (isBrowserSide(exchange.to)) return exchange;
  }

  return undefined;
}

function formatExchange(exchange: ExchangeLine): string {
  const speaker = speakerLabel(exchange.from);
  const shownWords = stripChatGptLabel(exchange.text);

  return `\n${speaker}:\n\n${shownWords}\n`;
}

function isBrowserSide(sideName: string): boolean {
  if (sideName == "chatgpt") return true;
  if (sideName == "claude") return true;
  if (sideName == "gemini") return true;
  if (sideName == "grok") return true;
  if (sideName == "perplexity") return true;
  if (sideName == "deepseek") return true;
  if (sideName == "duck") return true;
  if (sideName == "arena") return true;

  return false;
}

function speakerLabel(sideName: string): string {
  if (sideName == "chatgpt") return "ChatGPT";
  if (sideName == "claude") return "Claude";
  if (sideName == "gemini") return "Gemini";
  if (sideName == "grok") return "Grok";
  if (sideName == "perplexity") return "Perplexity";
  if (sideName == "deepseek") return "DeepSeek";
  if (sideName == "duck") return "Duck.ai";
  if (sideName == "arena") return "Arena";
  if (sideName == "terminal") return "Agent";

  const first = sideName[0];

  if (first == null) return "Agent";

  return first.toUpperCase() + sideName.slice(1);
}

// The page label is not part of the reply.
// "ChatGPT said:ChatGPTpong" is shown as "pong".
// A real reply that starts with "ChatGPT" keeps that word when a space follows the label.
function stripChatGptLabel(turnWords: string): string {
  const gluedLabel = "ChatGPT said:ChatGPT";

  if (turnWords.startsWith(gluedLabel))
    return turnWords.slice(gluedLabel.length).trim();

  const spokenLabel = "ChatGPT said:";

  if (turnWords.startsWith(spokenLabel))
    return turnWords.slice(spokenLabel.length).trim();

  return turnWords.trim();
}

function renderInspectJson(exchanges: ExchangeLine[]): string {
  return `${JSON.stringify(exchanges, null, 2)}\n`;
}
