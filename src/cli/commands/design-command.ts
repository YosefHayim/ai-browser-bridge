// Runs one Claude Design operation through the shared Chrome hold.
// Design is not a chat site, so a chat provider is refused.

import { callThroughChromeHold, type HoldCall } from "@/browser/chrome-hold.ts";
import {
  type DesignActionExtras,
  pickDesignAction,
} from "@/providers/design/design-action.ts";
import { getSettings } from "@/settings.ts";
import { pickHoldAddress } from "../fresh-hold.ts";
import type { CliOptionValues } from "../parse-args.ts";
import { describeHoldAnswer } from "./print-held.ts";

export async function runDesignCommand(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const isProviderNamed = flags.provider != null && flags.provider.length > 0;

  if (isProviderNamed) throw new Error("Design does not take --provider.");

  const extras = pickDesignExtras(flags);

  pickDesignAction(positionals, extras);

  const settings = await getSettings(flags);
  const call: HoldCall = {
    kind: "design",
    address: pickHoldAddress(settings),
    designWords: positionals,
  };

  if (extras.prompt != null) call.designPrompt = extras.prompt;
  if (extras.effort != null) call.designEffort = extras.effort;
  if (extras.filePaths != null) call.filePaths = extras.filePaths;

  const holdAnswer = await callThroughChromeHold(call);

  process.stdout.write(
    describeHoldAnswer(holdAnswer.heldMessage, flags.asJson),
  );
}

function pickDesignExtras(flags: CliOptionValues): DesignActionExtras {
  const extras: DesignActionExtras = {};
  const isPromptSet = flags.prompt != null && flags.prompt.length > 0;
  const isEffortSet = flags.effort != null && flags.effort.length > 0;

  if (isPromptSet && flags.prompt != null) extras.prompt = flags.prompt;
  if (isEffortSet && flags.effort != null) extras.effort = flags.effort;
  if (flags.file != null) extras.filePaths = flags.file;

  return extras;
}
