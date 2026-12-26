// Turns the ask flags into the request the background Chrome process runs:
// which chat, which model and tools, and which limits.

import type { AskLimits, AskRequest } from "@/background-chrome/call.ts";
import type { AskTarget, AskTools } from "@/chat/ask-chatgpt.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import type { ResolvedSettings } from "@/cli/settings.ts";
import { getSiteByName } from "@/providers/sites/site-by-name.ts";
import { refuseSiteTool } from "@/providers/sites/site-capabilities.ts";

export interface AskConversationChoice {
  conversationId?: string;
  startNew: boolean;
}

export function readAskConversation(
  flags: CliOptionValues,
): AskConversationChoice {
  const conversationId = flags.conversation;
  const hasConversation = conversationId != null && conversationId.length > 0;

  if (flags.startNew && hasConversation) {
    throw new Error("Pass either --new or --conversation.");
  }

  if (hasConversation) {
    return { conversationId, startNew: flags.startNew };
  }

  return { startNew: flags.startNew };
}

export function createAskRequest(
  settings: ResolvedSettings,
  prompt: string,
  timeoutMs: number | undefined,
  conversationId: string | undefined,
  target: AskTarget,
  startNew: boolean,
): AskRequest {
  const limits: AskLimits = { startNew };

  if (timeoutMs != null) {
    limits.timeoutMs = timeoutMs;
  }

  if (conversationId != null) {
    limits.conversationId = conversationId;
  }

  if (settings.cdpUrl != null) {
    limits.cdpUrl = settings.cdpUrl;
  }

  if (settings.debugPort != null) {
    limits.debugPort = settings.debugPort;
  }

  return {
    prompt,
    target,
    limits,
  };
}

export function refuseExtraAskFlags(flags: CliOptionValues): void {
  const site = getSiteByName(flags.provider);
  const requestedModel = flags.model;
  const hasModel = requestedModel != null && requestedModel.length > 0;

  refuseSiteTool(site.label, site.id, "model", hasModel);

  const reasoningLevel = flags.reasoning;
  const hasReasoning = reasoningLevel != null && reasoningLevel.length > 0;

  refuseSiteTool(site.label, site.id, "reasoning", hasReasoning);
  refuseSiteTool(site.label, site.id, "stop", flags.stop == true);

  const modeName = flags.mode;
  const hasMode = modeName != null && modeName.length > 0;

  refuseSiteTool(site.label, site.id, "mode", hasMode);

  const filePaths = flags.file;
  const hasFile = filePaths != null && filePaths.length > 0;

  refuseSiteTool(site.label, site.id, "file", hasFile);
  refuseSiteTool(site.label, site.id, "search", flags.search == true);
  refuseSiteTool(site.label, site.id, "image", flags.image == true);
  refuseSiteTool(site.label, site.id, "research", flags.research == true);
}

export function readAskTarget(
  flags: CliOptionValues,
  conversationChoice: AskConversationChoice,
): AskTarget {
  const target: AskTarget = {};

  if (flags.model != null && flags.model.length > 0) {
    target.model = flags.model;
  }

  if (flags.reasoning != null && flags.reasoning.length > 0) {
    target.reasoning = flags.reasoning;
  }

  if (flags.stop == true) {
    target.stop = true;
  }

  if (flags.mode != null && flags.mode.length > 0) {
    target.mode = flags.mode;
  }

  const query = conversationChoice.conversationId;
  const hasQuery =
    conversationChoice.startNew == false && query != null && query.length > 0;

  if (hasQuery) {
    target.query = query;
  }

  const tools = readAskTools(flags);

  if (tools != null) {
    target.tools = tools;
  }

  return target;
}

function readAskTools(flags: CliOptionValues): AskTools | undefined {
  const filePaths = flags.file;
  const hasFile = filePaths != null && filePaths.length > 0;
  const hasTool =
    flags.search == true ||
    flags.image == true ||
    flags.research == true ||
    hasFile;

  if (hasTool == false) {
    return undefined;
  }

  const tools: AskTools = {
    search: flags.search == true,
    image: flags.image == true,
    research: flags.research == true,
  };

  if (hasFile && filePaths != null) {
    tools.filePaths = filePaths;
  }

  return tools;
}
