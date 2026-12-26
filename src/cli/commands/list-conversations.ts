// Lists ChatGPT conversations from the terminal.
// A fuzzy query ranks titles. rename, archive, move, loose, and history use the desk.

import { callThroughChromeHold } from "@/chrome-hold/chrome-hold.ts";
import { pickHoldAddress } from "@/chrome-hold/fresh-hold.ts";
import type { ConversationsCall } from "@/chrome-hold/hold-call.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import { getSettings } from "@/cli/settings.ts";
import { removeTerminalControls } from "@/common/terminal-controls.ts";
import type { SidebarConversation } from "@/providers/sites/chat-site.ts";
import { pickConversationDeskWords, runDesk } from "./chat-desk.ts";

export async function runConversations(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const deskWords = pickConversationDeskWords(positionals);

  if (deskWords != null) {
    await runDesk(flags, deskWords);
    return;
  }

  const settings = await getSettings(flags);
  const query = pickConversationQuery(positionals, flags.fuzzy);
  const call: ConversationsCall = {
    kind: "conversations",
    address: pickHoldAddress(settings, flags.provider),
  };

  if (query != null && query.length > 0) {
    call.query = query;
  }

  const holdAnswer = await callThroughChromeHold(call);
  const conversations = pickConversationList(holdAnswer.heldMessage);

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

function pickConversationQuery(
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

function pickConversationList(heldList: unknown): SidebarConversation[] {
  if (Array.isArray(heldList) == false) {
    throw new Error("Chrome hold returned an unexpected conversation list.");
  }

  const conversations: SidebarConversation[] = [];

  for (const heldConversation of heldList) {
    conversations.push(pickConversation(heldConversation));
  }

  return conversations;
}

function pickConversation(heldConversation: unknown): SidebarConversation {
  if (typeof heldConversation != "object" || heldConversation == null) {
    throw new Error("Chrome hold returned an unexpected conversation list.");
  }

  const id = Reflect.get(heldConversation, "id");
  const title = Reflect.get(heldConversation, "title");
  const href = Reflect.get(heldConversation, "href");

  if (typeof id != "string" || typeof title != "string") {
    throw new Error("Chrome hold returned an unexpected conversation list.");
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
  const score = Reflect.get(heldConversation, "score");

  if (typeof score == "number") {
    conversation.score = score;
  }

  return conversation;
}
