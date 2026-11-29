import { PlaywrightChromeController } from "@/browser/playwright-cdp.ts";
import { searchConversations } from "@/capabilities/search-conversations.ts";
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
    const conversations = await searchConversations({ browser, provider }, { query });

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
