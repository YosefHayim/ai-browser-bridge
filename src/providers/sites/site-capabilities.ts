// Says which ask flags each site actually has.
// ChatGPT keeps every tool. Every site shows a stop button while it answers.
// --model and --mode follow the page.

import type { SiteId } from "@/providers/sites/chat-site.ts";

export type SiteToolName = "file" | "search" | "image" | "research";

export type SiteAskFlag =
  | SiteToolName
  | "model"
  | "reasoning"
  | "stop"
  | "mode";

export function canSiteUseAskFlag(id: SiteId, flag: SiteAskFlag): boolean {
  if (flag == "model") {
    return id != "deepseek";
  }

  if (flag == "reasoning") {
    return id == "chatgpt" || id == "claude";
  }

  if (flag == "stop") {
    return true;
  }

  if (flag == "mode") {
    return id == "arena";
  }

  return canSiteUseTool(id, flag);
}

export function canSiteUseTool(id: SiteId, tool: SiteToolName): boolean {
  if (id == "chatgpt") {
    return true;
  }

  if (id == "claude") {
    return tool == "file";
  }

  if (id == "gemini") {
    return tool == "file" || tool == "search" || tool == "image";
  }

  if (id == "grok") {
    return tool == "file" || tool == "image";
  }

  if (id == "perplexity") {
    return tool == "file" || tool == "search" || tool == "research";
  }

  if (id == "deepseek") {
    return tool == "file" || tool == "search" || tool == "research";
  }

  if (id == "duck") {
    return tool == "file" || tool == "search" || tool == "image";
  }

  if (id == "arena") {
    return tool == "file" || tool == "search" || tool == "image";
  }

  return false;
}

export function refuseSiteTool(
  label: string,
  id: SiteId,
  flag: SiteAskFlag,
  enabled: boolean,
): void {
  if (enabled == false) {
    return;
  }

  if (canSiteUseAskFlag(id, flag)) {
    return;
  }

  // A site with a model menu keeps its modes there, such as Grok's Fast and Expert.
  const canPickModel = flag == "mode" && canSiteUseAskFlag(id, "model");

  if (canPickModel) {
    throw new Error(
      `${label} ask does not take --mode. Pick a choice from the page's model menu with --model.`,
    );
  }

  throw new Error(`${label} ask does not take --${flag}.`);
}
