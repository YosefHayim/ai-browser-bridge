// Reads an ask that a command sent: its prompt, its target, and its limits.

import type { AskRequest } from "@/background-chrome/call.ts";
import {
  pickFields,
  pickFilePaths,
  pickOptionalCdpUrl,
  pickOptionalPort,
  pickOptionalString,
  pickOptionalWholeNumber,
  pickRequiredString,
} from "@/background-chrome/read-fields.ts";
import type { AskTarget, AskTools } from "@/chat/ask-chatgpt.ts";

export function parseAskRequest(askLine: string): AskRequest {
  let parsed: unknown;

  try {
    parsed = JSON.parse(askLine);
  } catch {
    throw new Error(
      "Background Chrome process received an ask it could not read.",
    );
  }

  const askFields = pickFields(
    parsed,
    "Background Chrome process received an empty ask.",
  );
  const limits = pickFields(
    askFields["limits"],
    "Background Chrome process received an ask without its limits.",
  );
  const target = pickFields(
    askFields["target"],
    "Background Chrome process received an ask without its target.",
  );
  const startNew = limits["startNew"];

  if (typeof startNew != "boolean") {
    throw new Error(
      "Background Chrome process received an ask without startNew.",
    );
  }

  const askRequest: AskRequest = {
    prompt: pickRequiredString(askFields, "prompt"),
    target: pickAskTarget(target),
    limits: { startNew },
  };
  const timeoutMs = pickOptionalWholeNumber(limits, "timeoutMs");
  const conversationId = pickOptionalString(limits, "conversationId");
  const cdpUrl = pickOptionalCdpUrl(limits);
  const debugPort = pickOptionalPort(limits, "debugPort");

  if (timeoutMs != null) {
    askRequest.limits.timeoutMs = timeoutMs;
  }

  if (conversationId != null) {
    askRequest.limits.conversationId = conversationId;
  }

  if (cdpUrl != null) {
    askRequest.limits.cdpUrl = cdpUrl;
  }

  if (debugPort != null) {
    askRequest.limits.debugPort = debugPort;
  }

  const detach = limits["detach"];
  const isDetachUnreadable = detach != null && typeof detach != "boolean";

  if (isDetachUnreadable) {
    throw new Error(
      "Background Chrome process received an ask it could not read.",
    );
  }

  if (detach == true) {
    askRequest.limits.detach = true;
  }

  const separateTab = limits["separateTab"];
  const isSeparateTabUnreadable =
    separateTab != null && typeof separateTab != "boolean";

  if (isSeparateTabUnreadable) {
    throw new Error(
      "Background Chrome process received an ask it could not read.",
    );
  }

  // Only a new chat gets its own tab, so two tabs never type into one chat.
  const isSeparateTabForOpenChat = separateTab == true && startNew == false;

  if (isSeparateTabForOpenChat) {
    throw new Error(
      "Background Chrome process received a separate-tab ask for an open chat.",
    );
  }

  if (separateTab == true) {
    askRequest.limits.separateTab = true;
  }

  return askRequest;
}

function pickAskTarget(askTargetFields: Record<string, unknown>): AskTarget {
  const target: AskTarget = {};
  const query = pickOptionalString(askTargetFields, "query");
  const model = pickOptionalString(askTargetFields, "model");
  const reasoning = pickOptionalString(askTargetFields, "reasoning");
  const mode = pickOptionalString(askTargetFields, "mode");
  const stop = askTargetFields["stop"] == true;

  if (query != null) {
    target.query = query;
  }

  if (model != null) {
    target.model = model;
  }

  if (reasoning != null) {
    target.reasoning = reasoning;
  }

  if (mode != null && mode.length > 0) {
    target.mode = mode;
  }

  if (stop) {
    target.stop = true;
  }

  const tools = pickAskTools(askTargetFields["tools"]);

  if (tools != null) {
    target.tools = tools;
  }

  return target;
}

function pickAskTools(unparsedTools: unknown): AskTools | undefined {
  if (unparsedTools == null) {
    return undefined;
  }

  const toolFields = pickFields(
    unparsedTools,
    "Background Chrome process received ask tools it could not read.",
  );
  const tools: AskTools = {
    search: toolFields["search"] == true,
    image: toolFields["image"] == true,
    research: toolFields["research"] == true,
  };
  const filePaths = pickFilePaths(toolFields);

  if (filePaths != null) {
    tools.filePaths = filePaths;
  }

  return tools;
}
