// Prepares the site tools an ask asked for, then attaches a file.
// Each site only accepts the tools that appear on its composer.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { AskTools } from "@/chat/ask-chatgpt.ts";
import { attachComposerFile } from "@/providers/attach-composer-file.ts";
import type { SiteId } from "@/providers/chat-site.ts";
import { chooseDeepSeekTools } from "@/providers/deepseek/deepseek-composer-tools.ts";
import { chooseDuckTools } from "@/providers/duck/duck-composer-tools.ts";
import {
  chooseGeminiTools,
  finishGeminiFileField,
  prepareGeminiFileField,
} from "@/providers/gemini/gemini-composer-tools.ts";
import { chooseGrokTools } from "@/providers/grok/grok-composer-tools.ts";
import { siteLabel } from "@/providers/open-site.ts";
import { choosePerplexityTools } from "@/providers/perplexity/perplexity-composer-tools.ts";

export async function chooseSiteTools(
  id: SiteId,
  page: ChromeTab,
  tools: AskTools | undefined,
): Promise<void> {
  if (tools == null) return;

  if (id == "gemini") await chooseGeminiTools(page, tools);
  if (id == "grok") await chooseGrokTools(page, tools);
  if (id == "perplexity") await choosePerplexityTools(page, tools);
  if (id == "deepseek") await chooseDeepSeekTools(page, tools);
  if (id == "duck") await chooseDuckTools(page, tools);

  if (tools.filePath == null) return;

  if (id == "gemini") await prepareGeminiFileField(page);

  await attachComposerFile(page, tools.filePath, siteLabel(id));

  if (id == "gemini") await finishGeminiFileField(page);
}
