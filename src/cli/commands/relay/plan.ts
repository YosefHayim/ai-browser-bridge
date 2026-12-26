// Reads the relay flags into a plan: the topic, the two sides, and the round
// limit. A plan that cannot work is refused here, before anything is sent.

import type { AskTarget } from "@/chat/ask-chatgpt.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import type { ChatSite, SiteId } from "@/providers/sites/chat-site.ts";
import { getSiteByName } from "@/providers/sites/site-by-name.ts";
import { refuseSiteTool } from "@/providers/sites/site-capabilities.ts";

// One site in the talk, and the model and reasoning its new chat starts with.
export interface RelaySide {
  site: SiteId;
  label: string;
  firstTarget: AskTarget;
}

export interface RelayPlan {
  topic: string;
  opener: RelaySide;
  answerer: RelaySide;
  roundLimit: number;
}

const defaultRoundLimit = 10;
const largestRoundLimit = 50;

export function readRelayPlan(
  flags: CliOptionValues,
  positionals: readonly string[],
): RelayPlan {
  const topic = requireRelayTopic(flags, positionals);
  const plan: RelayPlan = {
    topic,
    opener: createRelaySide(
      flags.from ?? "chatgpt",
      flags.fromModel,
      flags.fromReasoning,
    ),
    answerer: createRelaySide(
      requireAnswererName(flags.to),
      flags.toModel,
      flags.toReasoning,
    ),
    roundLimit: readRoundLimit(flags.turns),
  };

  refuseOneSiteRelay(plan);

  return plan;
}

function requireRelayTopic(
  flags: CliOptionValues,
  positionals: readonly string[],
): string {
  const typedTopic = positionals.join(" ").trim();

  if (typedTopic.length > 0) {
    return typedTopic;
  }

  const promptFlag = flags.prompt?.trim();
  const hasPromptFlag = promptFlag != null && promptFlag.length > 0;

  if (hasPromptFlag) {
    return promptFlag;
  }

  throw new Error(
    'relay needs a topic, such as bridge relay --to claude "Tabs or spaces?".',
  );
}

function requireAnswererName(answererName: string | undefined): string {
  const isAnswererMissing = answererName == null || answererName.length == 0;

  if (isAnswererMissing) {
    throw new Error(
      "relay needs --to <site>, the site that answers the opener.",
    );
  }

  return answererName;
}

export function createRelaySide(
  siteName: string,
  modelName: string | undefined,
  reasoningLevel: string | undefined,
): RelaySide {
  const site: ChatSite = getSiteByName(siteName);
  const firstTarget: AskTarget = {};
  const hasModel = modelName != null && modelName.length > 0;
  const hasReasoning = reasoningLevel != null && reasoningLevel.length > 0;

  refuseSiteTool(site.label, site.id, "model", hasModel);
  refuseSiteTool(site.label, site.id, "reasoning", hasReasoning);

  if (hasModel) {
    firstTarget.model = modelName;
  }

  if (hasReasoning) {
    firstTarget.reasoning = reasoningLevel;
  }

  return { site: site.id, label: site.label, firstTarget };
}

// Both sides use the same tab of a site, so one site cannot talk to itself.
export function refuseOneSiteRelay(plan: RelayPlan): void {
  const isOneSite = plan.opener.site == plan.answerer.site;

  if (isOneSite) {
    throw new Error(
      `relay needs two different sites. Both sides are ${plan.opener.label}.`,
    );
  }
}

export function readRoundLimit(typedLimit: string | undefined): number {
  if (typedLimit == null) {
    return defaultRoundLimit;
  }

  const roundLimit = Number(typedLimit);
  const isWholeNumber = Number.isInteger(roundLimit);
  const isInRange = roundLimit >= 1 && roundLimit <= largestRoundLimit;

  if (isWholeNumber && isInRange) {
    return roundLimit;
  }

  throw new Error(
    `--turns takes a whole number from 1 to ${largestRoundLimit}.`,
  );
}
