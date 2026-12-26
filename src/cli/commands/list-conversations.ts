// Lists ChatGPT conversations from the terminal.
// A fuzzy query ranks titles. rename, archive, move, loose, and history are chat actions.

import type { ConversationsCall } from "@/background-chrome/call.ts";
import { readChromeAddress } from "@/background-chrome/chrome-address.ts";
import { callBackgroundChrome } from "@/background-chrome/send-call.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import { getSettings } from "@/cli/settings.ts";
import { removeTerminalControls } from "@/common/terminal-controls.ts";
import type { SidebarConversation } from "@/providers/sites/chat-site.ts";
import {
  parseConversationActionWords,
  runChatActionCommand,
} from "./chat-actions.ts";

export async function runConversations(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const actionWords = parseConversationActionWords(positionals);

  if (actionWords != null) {
    await runChatActionCommand(flags, actionWords);
    return;
  }

  const settings = await getSettings(flags);
  const query = readConversationQuery(positionals, flags.fuzzy);
  const call: ConversationsCall = {
    kind: "conversations",
    address: readChromeAddress(settings, flags.provider),
  };

  if (query != null && query.length > 0) {
    call.query = query;
  }

  const chromeAnswer = await callBackgroundChrome(call);
  const conversations = parseConversationList(chromeAnswer.unparsedAnswer);

  if (flags.asJson) {
    console.log(JSON.stringify(conversations, null, 2));
    return;
  }

  for (const conversation of conversations) {
    console.log(
      removeTerminalControls(`${conversation.id}\t${conversation.title}`),
    );
  }
}

function readConversationQuery(
  positionals: readonly string[],
  fuzzy: string | undefined,
): string | undefined {
  const queryFromArguments = positionals.join(" ").trim();

  if (queryFromArguments.length > 0) {
    return queryFromArguments;
  }

  if (fuzzy != null && fuzzy.length > 0) {
    return fuzzy;
  }

  return undefined;
}

function parseConversationList(unparsedList: unknown): SidebarConversation[] {
  if (Array.isArray(unparsedList) == false) {
    throw new Error(
      "Background Chrome process returned an unexpected conversation list.",
    );
  }

  const conversations: SidebarConversation[] = [];

  for (const unparsedConversation of unparsedList) {
    conversations.push(parseConversation(unparsedConversation));
  }

  return conversations;
}

function parseConversation(unparsedConversation: unknown): SidebarConversation {
  if (typeof unparsedConversation != "object" || unparsedConversation == null) {
    throw new Error(
      "Background Chrome process returned an unexpected conversation list.",
    );
  }

  const id = Reflect.get(unparsedConversation, "id");
  const title = Reflect.get(unparsedConversation, "title");
  const href = Reflect.get(unparsedConversation, "href");

  if (typeof id != "string" || typeof title != "string") {
    throw new Error(
      "Background Chrome process returned an unexpected conversation list.",
    );
  }

  let conversationHref = "";

  if (typeof href == "string") {
    conversationHref = href;
  }

  const conversation: SidebarConversation = {
    id,
    title,
    href: conversationHref,
  };
  const score = Reflect.get(unparsedConversation, "score");

  if (typeof score == "number") {
    conversation.score = score;
  }

  return conversation;
}
