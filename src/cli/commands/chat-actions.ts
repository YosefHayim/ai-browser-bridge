// Runs a ChatGPT chat action through the shared background Chrome process.
// Projects, conversations, tasks, files, rewind, and the connector each map onto one action.

import { readChromeAddress } from "@/background-chrome/chrome-address.ts";
import { callBackgroundChrome } from "@/background-chrome/send-call.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import { getSettings } from "@/cli/settings.ts";
import { makeFolderWordAbsolute } from "@/common/absolute-folder.ts";
import { parseChatAction } from "@/providers/chatgpt/chat-actions.ts";
import { requireChatGptCommand } from "@/providers/sites/site-by-name.ts";
import { describeAnswer } from "./print-answer.ts";

export async function runTasks(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  await runChatActionCommand(flags, parseTasksWords(positionals));
}

export async function runDownload(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  await runChatActionCommand(
    flags,
    parseDownloadWords(positionals, flags.conversation),
  );
}

export async function runRewind(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  await runChatActionCommand(flags, createRewindWords(positionals));
}

export async function runConnector(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const providerName = flags.provider;
  const isCustomConnector = providerName == "claude" || providerName == "grok";

  if (isCustomConnector) {
    const setup = parseSetupConnectorWords(positionals);
    const settings = await getSettings(flags);
    const chromeAnswer = await callBackgroundChrome({
      kind: "desk",
      address: readChromeAddress(settings, providerName),
      deskWords: ["setup-connector", ...setup.nameWords],
      connectorUrl: setup.connectorUrl,
    });

    process.stdout.write(
      describeAnswer(chromeAnswer.unparsedAnswer, flags.asJson),
    );

    return;
  }

  await runChatActionCommand(flags, createConnectorWords(positionals));
}

export async function runLivePage(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  await runChatActionCommand(flags, parseLivePageWords(positionals));
}

export async function runChatActionCommand(
  flags: CliOptionValues,
  actionWords: readonly string[],
): Promise<void> {
  requireChatGptCommand("ChatGPT", flags.provider);
  parseChatAction(actionWords);

  const settings = await getSettings(flags);
  const chromeAnswer = await callBackgroundChrome({
    kind: "desk",
    address: readChromeAddress(settings, flags.provider),
    deskWords: actionWords,
  });

  process.stdout.write(
    describeAnswer(chromeAnswer.unparsedAnswer, flags.asJson),
  );
}

export function parseProjectDeleteWords(
  positionals: readonly string[],
): readonly string[] | undefined {
  if (positionals[0] != "delete") {
    return undefined;
  }

  return ["delete-project", ...positionals.slice(1)];
}

export function parseConversationActionWords(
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

  if (verb == "loose") {
    return ["list-loose", ...positionals.slice(1)];
  }

  if (verb == "history") {
    return ["search-history", ...positionals.slice(1)];
  }

  return undefined;
}

export function parseTasksWords(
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

  if (verb == "create") {
    return ["create-task", ...positionals.slice(1)];
  }

  throw new Error("Use list or create.");
}

// conversation names the chat to save from, so the open tab does not have to show it.
export function parseDownloadWords(
  positionals: readonly string[],
  conversation?: string,
): readonly string[] {
  const hasConversation = conversation != null;
  const isPageWork = positionals[0] == "wait" || positionals[0] == "clear";

  if (hasConversation && isPageWork) {
    throw new Error(
      "--conversation works only with bridge download <folder>. wait and clear use the open tab.",
    );
  }

  if (positionals[0] == "wait") {
    return ["wait-images", ...positionals.slice(1)];
  }

  if (positionals[0] == "clear") {
    if (positionals.length > 1) {
      throw new Error("Clearing composer files does not take more words.");
    }

    return ["clear-files"];
  }

  const downloadWords = makeFolderWordAbsolute(positionals, 0);

  if (hasConversation) {
    return ["download-conversation-files", conversation, ...downloadWords];
  }

  return ["download-files", ...downloadWords];
}

export function createRewindWords(
  positionals: readonly string[],
): readonly string[] {
  return ["rewind", ...positionals];
}

export function createConnectorWords(
  positionals: readonly string[],
): readonly string[] {
  return ["turn-on-connector", ...positionals];
}

export interface ConnectorSetupWords {
  nameWords: readonly string[];
  connectorUrl: string;
}

export function parseSetupConnectorWords(
  positionals: readonly string[],
): ConnectorSetupWords {
  if (positionals.length < 2) {
    throw new Error("Pass the connector name and address.");
  }

  const connectorUrl = positionals.at(-1)?.trim() ?? "";
  const nameWords = positionals.slice(0, -1);
  const connectorName = nameWords.join(" ").trim();
  const isSetupMissing = connectorName.length == 0 || connectorUrl.length == 0;

  if (isSetupMissing) {
    throw new Error("Pass the connector name and address.");
  }

  const isWebAddress =
    connectorUrl.startsWith("https://") || connectorUrl.startsWith("http://");

  if (isWebAddress == false) {
    throw new Error("Pass the connector address.");
  }

  return { nameWords, connectorUrl };
}

export function parseLivePageWords(
  positionals: readonly string[],
): readonly string[] {
  if (positionals.length > 0) {
    throw new Error("Live page status does not take more words.");
  }

  return ["live-status"];
}
