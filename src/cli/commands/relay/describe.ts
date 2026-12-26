// The text a relay shows and saves: each message, how the talk ended, and the
// whole transcript.

import { removeControlCharacters } from "@/common/terminal-controls.ts";
import type { RelayEnding, RelayMessage } from "./conversation.ts";
import type { RelayPlan } from "./plan.ts";
import { agreementWord } from "./prompts.ts";

export function describeRelayMessage(message: RelayMessage): string {
  return `## Round ${message.round}: ${message.label}\n\n${removeControlCharacters(message.reply)}\n\n`;
}

export function describeRelayEnding(
  plan: RelayPlan,
  ending: RelayEnding,
): string {
  const endingLines = ["## Ended", "", describeStopReason(plan, ending)];

  if (ending.error != null) {
    endingLines.push(`Error: ${ending.error}`);
  }

  for (const chat of ending.chats) {
    endingLines.push(
      `${chat.provider} chat: ${chat.conversationUrl ?? "none"}`,
    );
  }

  return `${endingLines.join("\n")}\n`;
}

function describeStopReason(plan: RelayPlan, ending: RelayEnding): string {
  switch (ending.stopReason) {
    case "agreed":
      return `Both sides said ${agreementWord} in round ${ending.rounds}.`;
    case "round-limit":
      return `Stopped at the round limit (${plan.roundLimit}) without agreement.`;
    case "failed":
      return `Stopped in round ${ending.rounds} because a site failed.`;
    case "save-failed":
      return `Stopped in round ${ending.rounds} because the transcript could not be saved.`;
  }
}

export function describeTranscript(
  plan: RelayPlan,
  messages: readonly RelayMessage[],
  ending: RelayEnding | null,
): string {
  let transcript = `# Relay: ${plan.opener.label} and ${plan.answerer.label}\n\nTopic: ${removeControlCharacters(plan.topic)}\n\n`;

  for (const message of messages) {
    transcript += describeRelayMessage(message);
  }

  if (ending != null) {
    transcript += describeRelayEnding(plan, ending);
  }

  return transcript;
}
