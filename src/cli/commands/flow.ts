// Runs one Google Flow studio operation through the shared Chrome hold.
// Flow is not a chat site, so a chat provider is refused.

import { resolve } from "node:path";
import {
  callThroughChromeHold,
  type HoldCall,
} from "@/chrome-hold/chrome-hold.ts";
import { pickHoldAddress } from "@/chrome-hold/fresh-hold.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import { getSettings } from "@/cli/settings.ts";
import { makeFolderWordAbsolute } from "@/common/absolute-folder.ts";
import { pickFlowAction } from "@/providers/flow/flow-action.ts";
import { describeHoldAnswer } from "./print-held.ts";

export async function runFlowCommand(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const isProviderNamed = flags.provider != null && flags.provider.length > 0;

  if (isProviderNamed) throw new Error("Flow does not take --provider.");

  pickFlowAction(positionals, flags.file, flags.out);

  let flowWords = positionals;

  if (positionals[0] == "download") {
    flowWords = makeFolderWordAbsolute(positionals, 1);
  }

  const settings = await getSettings(flags);
  const call: HoldCall = {
    kind: "flow",
    address: pickHoldAddress(settings),
    flowWords,
  };

  if (flags.file != null) {
    call.filePaths = flags.file;
  }

  if (flags.out != null && flags.out.length > 0) {
    call.flowDirectory = resolve(flags.out);
  }

  const holdAnswer = await callThroughChromeHold(call);

  process.stdout.write(
    describeHoldAnswer(holdAnswer.heldMessage, flags.asJson),
  );
}
