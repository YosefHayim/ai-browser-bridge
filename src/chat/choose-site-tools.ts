// Prepares the site tools an ask asked for, then attaches a file.
// Each site only accepts the tools that appear on its composer.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { AskTools } from "@/chat/ask-chatgpt.ts";
import { deepseek } from "@/providers/deepseek/deepseek.ts";
import { chooseDuckTools } from "@/providers/duck/duck-composer-tools.ts";
import { gemini } from "@/providers/gemini/gemini.ts";
import { grok } from "@/providers/grok/grok.ts";
import { perplexity } from "@/providers/perplexity/perplexity.ts";
import { attachComposerFile } from "@/providers/shared-page/attach-composer-file.ts";
import type { SiteId } from "@/providers/sites/chat-site.ts";
import { openNamedSite } from "@/providers/sites/open-site.ts";

export async function chooseSiteTools(
  id: SiteId,
  page: ChromeTab,
  tools: AskTools | undefined,
): Promise<void> {
  if (tools == null) {
    return;
  }

  if (id == "gemini") {
    await gemini.chooseTools(page, tools);
  }

  if (id == "grok") {
    await grok.chooseTools(page, tools);
  }

  if (id == "perplexity") {
    await perplexity.chooseTools(page, tools);
  }

  if (id == "deepseek") {
    await deepseek.chooseTools(page, tools);
  }

  if (id == "duck") {
    await chooseDuckTools(page, tools);
  }

  const filePaths = tools.filePaths;

  if (filePaths == null || filePaths.length == 0) {
    return;
  }

  if (id == "gemini") {
    await gemini.prepareFileField(page);
  }

  const site = openNamedSite(id);

  await attachComposerFile(page, filePaths, site.label);

  if (id == "gemini") {
    await gemini.finishFileField(page);
  }
}
