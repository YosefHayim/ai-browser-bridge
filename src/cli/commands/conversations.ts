// Lists ChatGPT conversations from the terminal.
// A fuzzy query ranks titles, and --json prints the same list for a script.

import { callThroughChromeHold, type HoldCall } from "@/browser/chrome-hold.ts";
import type { SidebarConversation } from "@/providers/chat-site.ts";
import { readSettings } from "@/settings.ts";
import { readHoldAddress } from "../fresh-hold.ts";
import type { CliOptionValues } from "../parse-args.ts";

export async function runConversations(
  flags: CliOptionValues,
  query: string | undefined,
): Promise<void> {
  const settings = await readSettings(flags);
  const call: HoldCall = {
    kind: "conversations",
    address: readHoldAddress(settings, flags.provider),
  };

  if (query != null && query.length > 0) call.query = query;

  const holdAnswer = await callThroughChromeHold(call);
  const conversations = readConversationList(holdAnswer.heldMessage);

  if (flags.asJson) {
    console.log(JSON.stringify(conversations, null, 2));
    return;
  }

  for (const conversation of conversations) {
    console.log(`${conversation.id}\t${conversation.title}`);
  }
}

function readConversationList(heldList: unknown): SidebarConversation[] {
  if (Array.isArray(heldList) == false) {
    throw new Error("Chrome hold returned an unexpected conversation list.");
  }

  const conversations: SidebarConversation[] = [];

  for (const heldConversation of heldList) {
    conversations.push(readConversation(heldConversation));
  }

  return conversations;
}

function readConversation(heldConversation: unknown): SidebarConversation {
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

  if (typeof href == "string") conversationHref = href;

  const conversation: SidebarConversation = {
    id,
    title,
    href: conversationHref,
  };
  const score = Reflect.get(heldConversation, "score");

  if (typeof score == "number") conversation.score = score;

  return conversation;
}
