// Prints the latest decision written in the conversation log.
// A decision is a turn whose text starts with Plan:.

import type { ExchangeLine } from "@/chat/exchange-log.ts";
import { getExchanges } from "@/chat/exchange-log.ts";
import { pickConversationIdFromUrl } from "@/chat/remembered-conversation.ts";
import { getSettings } from "@/cli/settings.ts";
import type { CliOptionValues } from "../parse-args.ts";
import { type InspectFilter, pickExchanges } from "./inspect.ts";

export function pickPlanConversation(
  positionals: string[],
): string | undefined {
  if (positionals.length > 1) throw new Error("Pass one conversation id.");

  const requested = positionals[0];

  if (requested == null || requested.length == 0) return undefined;

  const idInUrl = pickConversationIdFromUrl(requested);

  if (idInUrl != null) return idInUrl;

  return requested;
}

export async function runPlan(
  flags: CliOptionValues,
  requestedConversation: string | undefined,
): Promise<void> {
  const settings = await getSettings(flags);
  const exchanges = await getExchanges(settings.repoPath);
  const filter: InspectFilter = {};

  if (requestedConversation != null) {
    filter.conversationId = requestedConversation;
  }

  const picked = pickExchanges(exchanges, filter);
  const plan = getLatestPlan(picked);

  if (plan == null) {
    process.stdout.write("No plan yet.\n");
    return;
  }

  if (flags.asJson) {
    process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
    return;
  }

  process.stdout.write(describePlan(plan));
}

export function getLatestPlan(
  exchanges: ExchangeLine[],
): ExchangeLine | undefined {
  let index = exchanges.length - 1;

  while (index >= 0) {
    const exchange = exchanges[index];

    index -= 1;

    if (exchange == null) continue;

    const trimmedMessage = exchange.text.trim();

    if (trimmedMessage.startsWith("Plan:")) return exchange;
  }

  return undefined;
}

function describePlan(plan: ExchangeLine): string {
  let conversationId = "new";

  if (plan.conversationId != null) conversationId = plan.conversationId;

  const indentedPlan = plan.text.split("\n").map(getIndentedLine).join("\n");

  return `conversation ${conversationId}\n${plan.from} -> ${plan.to}\n${indentedPlan}\n`;
}

function getIndentedLine(line: string): string {
  return `  ${line}`;
}
