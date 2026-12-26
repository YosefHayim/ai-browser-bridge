// Lets two chat sites talk to each other. bridge only carries each reply from
// one site's tab to the other's, so no model runs on this computer. Each site
// sees the other's words as if the person at the keyboard wrote them. The talk
// ends when both sides say AGREED one after the other, at the round limit, on a
// failure, or on Ctrl+C. The transcript is saved after every reply, so Ctrl+C
// keeps everything said up to the last finished reply.

import { pickAnswerPath } from "@/cli/reply-notice.ts";
import { getSettings } from "@/cli/settings.ts";
import { writePrivateFile } from "@/common/private-file.ts";
import { removeTerminalControls } from "@/common/terminal-controls.ts";
import type { CliOptionValues } from "../../parse-args.ts";
import { pickTimeout } from "../ask/timeout.ts";
import {
  createRelaySideAsker,
  type RelayMessage,
  relayConversation,
} from "./conversation.ts";
import {
  describeRelayEnding,
  describeRelayMessage,
  describeTranscript,
} from "./describe.ts";
import { readRelayPlan } from "./plan.ts";

export async function runRelay(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const plan = readRelayPlan(flags, positionals);
  const timeoutMs = pickTimeout(flags.timeout);
  let transcriptPath: string | null = null;

  if (flags.out != null) {
    transcriptPath = await pickAnswerPath(flags.out);
  }

  const settings = await getSettings(flags);
  const askRelaySide = createRelaySideAsker(settings, timeoutMs);
  const messages: RelayMessage[] = [];

  async function saveRelayMessage(message: RelayMessage): Promise<void> {
    messages.push(message);

    if (transcriptPath == null) {
      process.stdout.write(
        removeTerminalControls(describeRelayMessage(message)),
      );
      return;
    }

    process.stderr.write(`Round ${message.round}: ${message.label} replied.\n`);
    await writePrivateFile(
      transcriptPath,
      describeTranscript(plan, messages, null),
    );
  }

  const ending = await relayConversation(plan, askRelaySide, saveRelayMessage);

  if (ending.stopReason == "failed") {
    process.exitCode = 1;
  }

  if (transcriptPath == null) {
    process.stdout.write(
      removeTerminalControls(describeRelayEnding(plan, ending)),
    );
    return;
  }

  await writePrivateFile(
    transcriptPath,
    describeTranscript(plan, messages, ending),
  );
  console.log(JSON.stringify({ ...ending, file: transcriptPath }, null, 2));
}
