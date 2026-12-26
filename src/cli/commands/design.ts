// Runs one Claude Design operation through the shared background Chrome
// process. Design works only in Claude, so a chat provider is refused.

import type { DesignRequest } from "@/background-chrome/call.ts";
import { readChromeAddress } from "@/background-chrome/chrome-address.ts";
import { callBackgroundChrome } from "@/background-chrome/send-call.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import { getSettings } from "@/cli/settings.ts";
import { makeFolderWordAbsolute } from "@/common/absolute-folder.ts";
import type { DesignAction } from "@/providers/design/action.ts";
import { parseDesignAction } from "@/providers/design/parse-action.ts";
import { readTimeout } from "./ask/timeout.ts";
import { describeAnswer } from "./print-answer.ts";

// export <design> <format> <folder>
const EXPORT_FOLDER_POSITION = 3;

export async function runDesignCommand(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  if (flags.provider != null) {
    throw new Error("Design does not take --provider.");
  }

  // Read the words here too, so a mistake stops before Chrome is used.
  const action = parseDesignAction(positionals, {});

  refuseTurnFlags(action.name, flags);

  let designWords = positionals;

  if (action.name == "export") {
    designWords = makeFolderWordAbsolute(positionals, EXPORT_FOLDER_POSITION);
  }

  const settings = await getSettings(flags);
  const call: DesignRequest = {
    kind: "design",
    address: readChromeAddress(settings),
    designWords,
  };
  const replyTimeoutMs = readTimeout(flags.timeout);

  if (flags.model != null) {
    call.designModel = flags.model;
  }

  if (flags.reasoning != null) {
    call.designReasoning = flags.reasoning;
  }

  if (flags.file != null) {
    call.filePaths = flags.file;
  }

  if (replyTimeoutMs != null) {
    call.replyTimeoutMs = replyTimeoutMs;
  }

  const chromeAnswer = await callBackgroundChrome(call);

  process.stdout.write(
    describeAnswer(chromeAnswer.unparsedAnswer, flags.asJson),
  );
}

// Only create and send give Claude work to do, so only they take these flags.
function refuseTurnFlags(
  actionName: DesignAction["name"],
  flags: CliOptionValues,
): void {
  if (actionName == "create" || actionName == "send") {
    return;
  }

  const givenFlags: string[] = [];

  if (flags.model != null) {
    givenFlags.push("--model");
  }

  if (flags.reasoning != null) {
    givenFlags.push("--reasoning");
  }

  if (flags.file != null) {
    givenFlags.push("--file");
  }

  if (flags.timeout != null) {
    givenFlags.push("--timeout");
  }

  if (givenFlags.length > 0) {
    throw new Error(
      `design ${actionName} does not take ${givenFlags.join(", ")}. Nothing was done. Run bridge design --help.`,
    );
  }
}
