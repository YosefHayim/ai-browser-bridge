// Lists ChatGPT conversations from the terminal.
// A fuzzy query ranks titles, and --json prints the same list for a script.

import { PlaywrightChromeController } from "@/browser/attach-chrome.ts";
import {
  type ConversationSearchRequest,
  searchConversations,
} from "@/chat/search-conversations.ts";
import { ChatGptProvider } from "@/providers/chatgpt/provider.ts";
import { readSettings } from "@/settings.ts";
import type { CliOptionValues } from "../parse-args.ts";

export async function runConversations(
  flags: CliOptionValues,
  query: string | undefined,
): Promise<void> {
  const settings = await readSettings(flags);
  const browser = await PlaywrightChromeController.connect(settings);

  try {
    const provider = new ChatGptProvider();
    const search: ConversationSearchRequest = {};
    if (query != null) search.query = query;
    const conversations = await searchConversations(
      { browser, provider },
      search,
    );

    if (flags.asJson) {
      console.log(JSON.stringify(conversations, null, 2));
      return;
    }

    for (const conversation of conversations) {
      console.log(`${conversation.id}\t${conversation.title}`);
    }
  } finally {
    await browser.disconnect();
  }
}
