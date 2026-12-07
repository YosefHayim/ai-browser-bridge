// Prints a saved conversation between ChatGPT and a local agent.
// Each speaker is its own block, with a blank line after the name and between turns.

import type { ExchangeLine } from "@/chat/exchange-log.ts";
import { ExchangeTail, getExchanges } from "@/chat/exchange-log.ts";
import { pickConversationIdFromUrl } from "@/chat/remembered-conversation.ts";
import { getSettings } from "@/cli/settings.ts";
import type { CliOptionValues } from "../parse-args.ts";

export interface InspectFilter {
  conversationId?: string;
  from?: string;
}

export interface InspectTail {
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
  const settings = await getSettings(flags);
  const filter = pickInspectFilter(flags, requestedConversation);
  const exchanges = await getExchanges(settings.repoPath);
  const picked = pickExchanges(exchanges, filter);
  const tail = createInspectTail(exchanges, picked, filter);

  if (flags.follow == false) {
    process.stdout.write(
      describeInspectSnapshot(exchanges, picked, tail, flags.asJson),
    );
    return;
  }

  if (flags.asJson) {
    for (const exchange of picked) console.log(JSON.stringify(exchange));
  }
  if (flags.asJson == false && picked.length > 0)
    process.stdout.write(describeInspect(picked, tail));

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
  var conversationId = getLatestConversationId(exchanges);

  if (pinned) conversationId = filter.conversationId;

  const selected = listConversationExchanges(exchanges, conversationId);
  var withInFlight = selected;

  if (pinned == false) withInFlight = mergeInFlight(exchanges, selected);

  return filterSpeaker(withInFlight, filter.from);
}

export function advanceInspectTail(
  tail: InspectTail,
  exchange: ExchangeLine,
): { tail: InspectTail; ready: ExchangeLine[] } {
  const isChosenSpeaker = isForSpeaker(exchange, tail.from);

  if (isChosenSpeaker == false) {
    return { tail: dropHeldTurn(tail, exchange), ready: [] };
  }

  const isInFlight = exchange.conversationId == null;

  if (
    isInFlight &&
    tail.pinned &&
    tail.turnIds.includes(exchange.turnId) == false
  ) {
    return { tail: { ...tail, held: [...tail.held, exchange] }, ready: [] };
  }

  if (isInFlight) return acceptExchange(tail, exchange, tail.conversationId);

  const isSameConversation =
    tail.conversationId == null ||
    exchange.conversationId == tail.conversationId;

  if (isSameConversation) {
    return acceptExchange(
      tail,
      exchange,
      tail.conversationId ?? exchange.conversationId,
    );
  }

  const turnAlreadyShown = tail.turnIds.includes(exchange.turnId);

  if (turnAlreadyShown && tail.pinned == false) {
    return acceptExchange(tail, exchange, exchange.conversationId);
  }

  return { tail: dropHeldTurn(tail, exchange), ready: [] };
}

export function describeInspect(
  exchanges: ExchangeLine[],
  tail: InspectTail,
): string {
  if (exchanges.length == 0) return "No conversation yet.\n";

  let headerId = tail.conversationId;

  if (headerId == null) headerId = "new";

  return `conversation ${headerId}\n\n${describeThreadSize(exchanges)}${exchanges.map(describeExchange).join("")}`;
}

function createInspectTail(
  exchanges: ExchangeLine[],
  picked: ExchangeLine[],
  filter: InspectFilter,
): InspectTail {
  const pinned =
    filter.conversationId != null && filter.conversationId.length > 0;
  const turnIds: string[] = [];
  for (const exchange of picked) {
    if (turnIds.includes(exchange.turnId) == false)
      turnIds.push(exchange.turnId);
  }

  const tail: InspectTail = {
    pinned,
    turnIds,
    held: [],
  };

  if (pinned) tail.held = listOpenPrompts(exchanges, picked);

  let conversationId = getLatestConversationId(exchanges);

  if (pinned) conversationId = filter.conversationId;
  if (conversationId != null) tail.conversationId = conversationId;
  if (filter.from != null) tail.from = filter.from;

  return tail;
}

async function followMatching(
  repoRoot: string,
  seenLineCount: number,
  tail: InspectTail,
  isForScripts: boolean,
  shownHeader: string | undefined,
  signal: AbortSignal,
): Promise<void> {
  var currentTail = tail;
  var header = shownHeader;
  const exchangeTail = new ExchangeTail(repoRoot, seenLineCount);

  while (signal.aborted == false) {
    const freshExchanges = await exchangeTail.getNew(signal);

    for (const exchange of freshExchanges) {
      const step = advanceInspectTail(currentTail, exchange);

      currentTail = step.tail;

      const nextHeader = currentTail.conversationId ?? header ?? "new";

      for (const ready of step.ready) {
        printReadyExchange(ready, nextHeader, isForScripts, header);
        header = nextHeader;
      }
    }
  }
}

function printReadyExchange(
  exchange: ExchangeLine,
  header: string,
  isForScripts: boolean,
  shownHeader: string | undefined,
): void {
  if (isForScripts) {
    console.log(JSON.stringify(exchange));
    return;
  }

  if (header != shownHeader) process.stdout.write(`conversation ${header}\n`);

  process.stdout.write(describeExchange(exchange));
}

function describeInspectSnapshot(
  exchanges: ExchangeLine[],
  picked: ExchangeLine[],
  tail: InspectTail,
  isForScripts: boolean,
): string {
  if (picked.length == 0) {
    if (exchanges.length == 0) return "No conversation yet.\n";
    return "No matching turns.\n";
  }

  if (isForScripts) return serializeExchanges(picked);

  return describeInspect(picked, tail);
}

function pickInspectFilter(
  flags: CliOptionValues,
  requestedConversation: string | undefined,
): InspectFilter {
  const filter: InspectFilter = {};
  const conversationId = pickRequestedConversation(requestedConversation);
  const from = pickRequestedSpeaker(flags.from);
  if (conversationId != null) filter.conversationId = conversationId;
  if (from != null) filter.from = from;

  return filter;
}

function pickRequestedConversation(
  candidate: string | undefined,
): string | undefined {
  if (candidate == null || candidate.length == 0) return undefined;

  return pickConversationIdFromUrl(candidate) ?? candidate;
}

function pickRequestedSpeaker(
  candidate: string | undefined,
): string | undefined {
  if (candidate == null) return undefined;

  const speaker = candidate.trim();
  if (speaker.length == 0) return undefined;

  return speaker;
}

function listConversationExchanges(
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
    if (getLocalSpeaker(exchange).toLowerCase() == speaker)
      turnIds.add(exchange.turnId);
  }

  return exchanges.filter(function matches(exchange) {
    return turnIds.has(exchange.turnId);
  });
}

function getLatestConversationId(
  exchanges: ExchangeLine[],
): string | undefined {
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
  tail: InspectTail,
  exchange: ExchangeLine,
  conversationId: string | undefined,
): { tail: InspectTail; ready: ExchangeLine[] } {
  const heldForTurn = tail.held.filter(function sameTurn(held) {
    return held.turnId == exchange.turnId;
  });
  const heldRest = tail.held.filter(function otherTurn(held) {
    return held.turnId != exchange.turnId;
  });
  let turnIds = tail.turnIds;

  if (tail.turnIds.includes(exchange.turnId) == false) {
    turnIds = [...tail.turnIds, exchange.turnId];
  }

  const nextTail: InspectTail = { ...tail, turnIds, held: heldRest };
  if (conversationId != null) nextTail.conversationId = conversationId;
  else delete nextTail.conversationId;

  return {
    tail: nextTail,
    ready: [...heldForTurn, exchange],
  };
}

function dropHeldTurn(tail: InspectTail, exchange: ExchangeLine): InspectTail {
  if (exchange.conversationId == null) return tail;

  return {
    ...tail,
    held: tail.held.filter(function otherTurn(held) {
      return held.turnId != exchange.turnId;
    }),
  };
}

function isForSpeaker(
  exchange: ExchangeLine,
  from: string | undefined,
): boolean {
  if (from == null) return true;

  return getLocalSpeaker(exchange).toLowerCase() == from.toLowerCase();
}

function getLocalSpeaker(exchange: ExchangeLine): string {
  if (isBrowserSide(exchange.from)) return exchange.to;

  return exchange.from;
}

function describeThreadSize(exchanges: ExchangeLine[]): string {
  var threadCharacters = 0;
  var promptCharacters = 0;

  for (const exchange of exchanges) {
    threadCharacters += exchange.text.length;
  }

  const latestPrompt = getLatestLocalPrompt(exchanges);

  if (latestPrompt != null) promptCharacters = latestPrompt.text.length;

  return `browser thread ${threadCharacters} characters\nlatest local prompt ${promptCharacters} characters\n`;
}

function getLatestLocalPrompt(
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

function describeExchange(exchange: ExchangeLine): string {
  const speaker = getSpeakerLabel(exchange.from);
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

function getSpeakerLabel(sideName: string): string {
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

function serializeExchanges(exchanges: ExchangeLine[]): string {
  return `${JSON.stringify(exchanges, null, 2)}\n`;
}
