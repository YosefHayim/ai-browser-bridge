// Says which ask tools each site actually has.
// ChatGPT keeps every tool. The other sites only keep the ones on their page.

import type { SiteId } from "@/providers/chat-site.ts";

export type SiteToolName = "file" | "search" | "image" | "research";

export function canSiteUseTool(id: SiteId, tool: SiteToolName): boolean {
  if (id == "chatgpt") return true;
  if (id == "claude") return tool == "file";
  if (id == "gemini") {
    return tool == "file" || tool == "search" || tool == "image";
  }
  if (id == "grok") return tool == "file" || tool == "image";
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
  tool: SiteToolName,
  enabled: boolean,
): void {
  if (enabled == false) return;
  if (canSiteUseTool(id, tool)) return;

  throw new Error(`${label} ask does not take --${tool}.`);
}
