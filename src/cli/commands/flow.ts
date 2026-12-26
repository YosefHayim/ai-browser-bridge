// Runs one Google Flow studio operation through the shared background Chrome
// process. Flow is not a chat site, so a chat provider is refused.

import { resolve } from "node:path";
import type { FlowRequest } from "@/background-chrome/call.ts";
import { pickChromeAddress } from "@/background-chrome/chrome-address.ts";
import { callBackgroundChrome } from "@/background-chrome/send-call.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import { getSettings } from "@/cli/settings.ts";
import { makeFolderWordAbsolute } from "@/common/absolute-folder.ts";
import { parseFlowAction } from "@/providers/flow/parse-action.ts";
import { describeAnswer } from "./print-answer.ts";

export async function runFlowCommand(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const isProviderNamed = flags.provider != null && flags.provider.length > 0;

  if (isProviderNamed) {
    throw new Error("Flow does not take --provider.");
  }

  const action = parseFlowAction(positionals, flags.file, flags.out);

  // Only generate starts from an image and saves the clip it makes.
  if (action.name != "generate") {
    if (flags.file != null) {
      throw new Error(
        `flow ${action.name} does not take --file. Nothing was done.`,
      );
    }

    if (flags.out != null) {
      throw new Error(
        `flow ${action.name} does not take --out. Nothing was done.`,
      );
    }
  }

  let flowWords = positionals;

  if (positionals[0] == "download") {
    flowWords = makeFolderWordAbsolute(positionals, 1);
  }

  const settings = await getSettings(flags);
  const call: FlowRequest = {
    kind: "flow",
    address: pickChromeAddress(settings),
    flowWords,
  };

  if (flags.file != null) {
    call.filePaths = flags.file;
  }

  if (flags.out != null && flags.out.length > 0) {
    call.flowDirectory = resolve(flags.out);
  }

  const chromeAnswer = await callBackgroundChrome(call);

  process.stdout.write(
    describeAnswer(chromeAnswer.unparsedAnswer, flags.asJson),
  );
}
