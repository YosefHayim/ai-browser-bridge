// Runs one Claude Design operation through the shared background Chrome
// process. Design is not a chat site, so a chat provider is refused.

import type { DesignRequest } from "@/background-chrome/call.ts";
import { pickChromeAddress } from "@/background-chrome/chrome-address.ts";
import { callBackgroundChrome } from "@/background-chrome/send-call.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import { getSettings } from "@/cli/settings.ts";
import { makeFolderWordAbsolute } from "@/common/absolute-folder.ts";
import type { DesignAction } from "@/providers/design/action.ts";
import {
  type DesignActionExtras,
  pickDesignAction,
} from "@/providers/design/parse-action.ts";
import { describeAnswer } from "./print-answer.ts";

export async function runDesignCommand(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const isProviderNamed = flags.provider != null && flags.provider.length > 0;

  if (isProviderNamed) {
    throw new Error("Design does not take --provider.");
  }

  const extras = pickDesignExtras(flags);

  const action = pickDesignAction(positionals, extras);

  refuseUnusedDesignFlags(action.verb, extras);

  const verb = positionals[0];
  let designWords = positionals;

  if (verb == "download-files" || verb == "download-zip") {
    designWords = makeFolderWordAbsolute(positionals, 2);
  }

  const settings = await getSettings(flags);
  const call: DesignRequest = {
    kind: "design",
    address: pickChromeAddress(settings),
    designWords,
  };

  if (extras.prompt != null) {
    call.designPrompt = extras.prompt;
  }

  if (extras.effort != null) {
    call.designEffort = extras.effort;
  }

  if (extras.filePaths != null) {
    call.filePaths = extras.filePaths;
  }

  if (extras.template != null) {
    call.designTemplate = extras.template;
  }

  if (extras.conversationId != null) {
    call.designConversation = extras.conversationId;
  }

  if (extras.waitMilliseconds != null) {
    call.designWaitMilliseconds = extras.waitMilliseconds;
  }

  const chromeAnswer = await callBackgroundChrome(call);

  process.stdout.write(
    describeAnswer(chromeAnswer.unparsedAnswer, flags.asJson),
  );
}

function refuseUnusedDesignFlags(
  verb: DesignAction["verb"],
  extras: DesignActionExtras,
): void {
  const givenFlags: string[] = [];

  if (extras.prompt != null) {
    givenFlags.push("--prompt");
  }

  if (extras.effort != null) {
    givenFlags.push("--effort");
  }

  if (extras.filePaths != null) {
    givenFlags.push("--file");
  }

  if (extras.template != null) {
    givenFlags.push("--template");
  }

  if (extras.conversationId != null) {
    givenFlags.push("--conversation");
  }

  if (extras.waitMilliseconds != null) {
    givenFlags.push("--timeout");
  }

  const usedFlags = listUsedDesignFlags(verb);
  const unusedFlags = givenFlags.filter(function isUnused(flag) {
    return usedFlags.includes(flag) == false;
  });

  if (unusedFlags.length > 0) {
    throw new Error(
      `design ${verb} does not take ${unusedFlags.join(", ")}. Nothing was done. Run bridge design --help.`,
    );
  }
}

function listUsedDesignFlags(verb: DesignAction["verb"]): string[] {
  switch (verb) {
    case "create":
      return ["--prompt", "--template", "--file", "--timeout"];
    case "send":
      return ["--conversation", "--file", "--timeout"];
    case "choose-model":
      return ["--effort"];
    case "put-files":
      return ["--file"];
    default:
      return [];
  }
}

function pickDesignExtras(flags: CliOptionValues): DesignActionExtras {
  const extras: DesignActionExtras = {};
  const isPromptSet = flags.prompt != null && flags.prompt.length > 0;
  const isEffortSet = flags.effort != null && flags.effort.length > 0;

  const isTemplateSet = flags.template != null && flags.template.length > 0;
  const isConversationSet =
    flags.conversation != null && flags.conversation.length > 0;

  if (isPromptSet && flags.prompt != null) {
    extras.prompt = flags.prompt;
  }

  if (isEffortSet && flags.effort != null) {
    extras.effort = flags.effort;
  }

  if (flags.file != null) {
    extras.filePaths = flags.file;
  }

  if (isTemplateSet && flags.template != null) {
    extras.template = flags.template;
  }

  if (isConversationSet && flags.conversation != null) {
    extras.conversationId = flags.conversation;
  }

  const waitMilliseconds = pickDesignWait(flags.timeout);

  if (waitMilliseconds != null) {
    extras.waitMilliseconds = waitMilliseconds;
  }

  return extras;
}

function pickDesignWait(timeout: string | undefined): number | null {
  if (timeout == null || timeout.length == 0) {
    return null;
  }

  const waitMilliseconds = Number(timeout);
  const isWaitUnusable =
    Number.isFinite(waitMilliseconds) == false || waitMilliseconds < 0;

  if (isWaitUnusable) {
    throw new Error("Pass a timeout in milliseconds.");
  }

  return waitMilliseconds;
}
