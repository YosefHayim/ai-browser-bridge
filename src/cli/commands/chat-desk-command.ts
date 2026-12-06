// Runs a ChatGPT desk action through the shared Chrome hold.
// Projects, conversations, tasks, files, rewind, and the connector each map onto one desk verb.

import { callThroughChromeHold } from "@/browser/chrome-hold.ts";
import { pickChatDeskAction } from "@/providers/chatgpt/chat-desk.ts";
import { requireChatGptCommand } from "@/providers/open-site.ts";
import { getSettings } from "@/settings.ts";
import { pickHoldAddress } from "../fresh-hold.ts";
import type { CliOptionValues } from "../parse-args.ts";
import { describeHoldAnswer } from "./print-held.ts";

export async function runTasks(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  await runDesk(flags, pickTasksWords(positionals));
}

export async function runDownload(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  await runDesk(flags, pickDownloadWords(positionals));
}

export async function runRewind(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  await runDesk(flags, pickRewindWords(positionals));
}

export async function runConnector(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  await runDesk(flags, pickConnectorWords(positionals));
}

export async function runLivePage(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  await runDesk(flags, pickLivePageWords(positionals));
}

export async function runDesk(
  flags: CliOptionValues,
  deskWords: readonly string[],
): Promise<void> {
  requireChatGptCommand("ChatGPT", flags.provider);
  pickChatDeskAction(deskWords);

  const settings = await getSettings(flags);
  const holdAnswer = await callThroughChromeHold({
    kind: "desk",
    address: pickHoldAddress(settings, flags.provider),
    deskWords,
  });

  process.stdout.write(
    describeHoldAnswer(holdAnswer.heldMessage, flags.asJson),
  );
}

export function pickProjectDeleteWords(
  positionals: readonly string[],
): readonly string[] | undefined {
  if (positionals[0] != "delete") return undefined;

  return ["delete-project", ...positionals.slice(1)];
}

export function pickConversationDeskWords(
  positionals: readonly string[],
): readonly string[] | undefined {
  const verb = positionals[0];

  if (verb == "rename") {
    return ["rename-conversation", ...positionals.slice(1)];
  }

  if (verb == "archive") {
    return ["archive-conversation", ...positionals.slice(1)];
  }

  if (verb == "move") {
    return ["move-conversation", ...positionals.slice(1)];
  }

  if (verb == "loose") return ["list-loose", ...positionals.slice(1)];

  if (verb == "history") {
    return ["search-history", ...positionals.slice(1)];
  }

  return undefined;
}

export function pickTasksWords(
  positionals: readonly string[],
): readonly string[] {
  const verb = positionals[0];
  const isList = verb == null || verb == "list";

  if (isList) {
    if (positionals.length > 1) {
      throw new Error("Scheduled tasks list does not take more words.");
    }

    return ["list-tasks"];
  }

  if (verb == "create") return ["create-task", ...positionals.slice(1)];

  throw new Error("Use list or create.");
}

export function pickDownloadWords(
  positionals: readonly string[],
): readonly string[] {
  if (positionals[0] == "wait") {
    return ["wait-images", ...positionals.slice(1)];
  }

  return ["download-files", ...positionals];
}

export function pickRewindWords(
  positionals: readonly string[],
): readonly string[] {
  return ["rewind", ...positionals];
}

export function pickConnectorWords(
  positionals: readonly string[],
): readonly string[] {
  return ["turn-on-connector", ...positionals];
}

export function pickLivePageWords(
  positionals: readonly string[],
): readonly string[] {
  if (positionals.length > 0) {
    throw new Error("Live page status does not take more words.");
  }

  return ["live-status"];
}
