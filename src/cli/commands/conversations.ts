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

  const outcome = await callThroughChromeHold(call);
  const conversations = readConversationList(outcome.body);

  if (flags.asJson) {
    console.log(JSON.stringify(conversations, null, 2));
    return;
  }

  for (const conversation of conversations) {
    console.log(`${conversation.id}\t${conversation.title}`);
  }
}

function readConversationList(value: unknown): SidebarConversation[] {
  if (Array.isArray(value) == false) {
    throw new Error("Chrome hold returned an unexpected conversation list.");
  }

  const conversations: SidebarConversation[] = [];

  for (const item of value) {
    conversations.push(readConversation(item));
  }

  return conversations;
}

function readConversation(value: unknown): SidebarConversation {
  if (typeof value != "object" || value == null) {
    throw new Error("Chrome hold returned an unexpected conversation list.");
  }

  const id = Reflect.get(value, "id");
  const title = Reflect.get(value, "title");
  const href = Reflect.get(value, "href");

  if (typeof id != "string" || typeof title != "string") {
    throw new Error("Chrome hold returned an unexpected conversation list.");
  }

  let hrefText = "";

  if (typeof href == "string") hrefText = href;

  const conversation: SidebarConversation = {
    id,
    title,
    href: hrefText,
  };
  const score = Reflect.get(value, "score");

  if (typeof score == "number") conversation.score = score;

  return conversation;
}
