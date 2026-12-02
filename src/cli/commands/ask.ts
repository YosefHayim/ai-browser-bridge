// Runs the ask command in the terminal.
// One prompt prints the reply as JSON, and an open terminal keeps the same conversation while the reply grows.

import type { Interface } from "node:readline/promises";
import {
  type AskLimits,
  askThroughChromeHold,
  type HeldAsk,
} from "@/browser/chrome-hold.ts";
import type { AskTarget, AskTools } from "@/chat/ask-chatgpt.ts";
import {
  type RememberedConversation,
  rememberConversation,
} from "@/chat/remembered-conversation.ts";
import type { SiteId } from "@/providers/chat-site.ts";
import { siteLabel } from "@/providers/open-site.ts";
import { refuseSiteTool } from "@/providers/site-capabilities.ts";
import { type ResolvedSettings, readSettings } from "@/settings.ts";
import type { CliOptionValues } from "../parse-args.ts";
import { WaitingDots } from "../waiting-dots.ts";
import { TerminalReplyPrinter } from "./terminal-reply.ts";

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

  if (hasConversation) return { conversationId, startNew: flags.startNew };

  return { startNew: flags.startNew };
}

export async function runAsk(
  flags: CliOptionValues,
  prompt: string | undefined,
  readline: Interface,
): Promise<void> {
  const timeoutMs = readTimeout(flags.timeout);
  const providedPrompt = readProvidedPrompt(prompt);
  const isHeadlessWithoutPrompt = needsTerminal(providedPrompt, flags.asJson);

  if (isHeadlessWithoutPrompt) {
    throw new Error(
      "Interactive ask needs a terminal. Pass a prompt or pipe text into --prompt.",
    );
  }

  const conversationChoice = readAskConversation(flags);
  const settings = await readSettings(flags);
  const hasProvidedPrompt = providedPrompt != null;

  if (hasProvidedPrompt) {
    refuseExtraAskFlags(flags);

    const waitingDots = new WaitingDots();

    waitingDots.start();

    try {
      const holdOutcome = await askThroughChromeHold(
        buildHeldAsk(
          settings,
          providedPrompt,
          timeoutMs,
          undefined,
          readAskTarget(flags, conversationChoice),
          conversationChoice.startNew,
        ),
        undefined,
        flags.provider,
      );

      console.log(JSON.stringify(holdOutcome.reply, null, 2));
    } finally {
      waitingDots.stop();
    }

    return;
  }

  await runInteractiveAsk(
    settings,
    timeoutMs,
    readline,
    conversationChoice,
    flags,
  );
}

async function runInteractiveAsk(
  settings: ResolvedSettings,
  timeoutMs: number | undefined,
  readline: Interface,
  conversationChoice: AskConversationChoice,
  flags: CliOptionValues,
): Promise<void> {
  const active: RememberedConversation = {};
  var pendingQuery = conversationChoice.conversationId;
  var startNew = conversationChoice.startNew;
  var conversationId: string | undefined;

  refuseExtraAskFlags(flags);

  const siteName = siteLabel(flags.provider);
  var promptLabel = "chatgpt";

  if (siteName != "ChatGPT" && flags.provider != null) {
    promptLabel = flags.provider;
  }

  console.log(
    `${siteName} is ready. Type /new for a new conversation, or /exit to leave.`,
  );

  while (true) {
    const promptFromReader = (
      await readline.question(`${promptLabel}> `)
    ).trim();
    const isExitRequested = isExitPrompt(promptFromReader);

    if (isExitRequested) break;

    const isNewConversation = promptFromReader == "/new";

    if (isNewConversation) {
      startNew = true;
      pendingQuery = undefined;
      console.log(`Next prompt starts a new ${siteName} conversation.`);
      continue;
    }

    const isPromptEmpty = promptFromReader.length == 0;

    if (isPromptEmpty) continue;

    const turnStartsNew = startNew;
    const target = readAskTarget(flags, {
      startNew: turnStartsNew,
    });

    conversationId = undefined;

    if (turnStartsNew) {
      delete active.conversationId;
    } else if (active.conversationId != null) {
      conversationId = active.conversationId;
    } else if (pendingQuery != null) {
      target.query = pendingQuery;
    }

    startNew = false;

    const waitingDots = new WaitingDots();
    const printer = new TerminalReplyPrinter(waitingDots);

    waitingDots.start();

    try {
      const holdOutcome = await askThroughChromeHold(
        buildHeldAsk(
          settings,
          promptFromReader,
          timeoutMs,
          conversationId,
          target,
          turnStartsNew,
        ),
        printer,
        flags.provider,
      );

      rememberConversation(active, holdOutcome.reply.conversationUrl);

      process.stdout.write("\n\n");
    } catch (error) {
      let message = String(error);

      if (error instanceof Error) message = error.message;

      console.error({ error: message });
    } finally {
      waitingDots.stop();
    }
  }
}

function buildHeldAsk(
  settings: ResolvedSettings,
  prompt: string,
  timeoutMs: number | undefined,
  conversationId: string | undefined,
  target: AskTarget,
  startNew: boolean,
): HeldAsk {
  const limits: AskLimits = { startNew };

  if (timeoutMs != null) limits.timeoutMs = timeoutMs;
  if (conversationId != null) limits.conversationId = conversationId;
  if (settings.cdpUrl != null) limits.cdpUrl = settings.cdpUrl;
  if (settings.debugPort != null) limits.debugPort = settings.debugPort;

  return {
    repoRoot: settings.repoPath,
    prompt,
    speaker: "terminal",
    target,
    limits,
  };
}

export function refuseExtraAskFlags(flags: CliOptionValues): void {
  const label = siteLabel(flags.provider);

  if (label == "ChatGPT") return;

  const id = readSiteId(flags.provider);

  const requestedName = flags.model;
  const isNameRefused =
    requestedName != null && requestedName.length > 0 && id != "arena";

  if (isNameRefused) {
    throw new Error(`${label} ask does not take --model.`);
  }

  const reasoningLevel = flags.reasoning;
  const isReasoningSet = reasoningLevel != null && reasoningLevel.length > 0;

  if (isReasoningSet) {
    throw new Error(`${label} ask does not take --reasoning.`);
  }

  const filePath = flags.file;

  refuseSiteTool(label, id, "file", filePath != null && filePath.length > 0);
  refuseSiteTool(label, id, "search", flags.search == true);
  refuseSiteTool(label, id, "image", flags.image == true);
  refuseSiteTool(label, id, "research", flags.research == true);
}

function readSiteId(provider: string | undefined): SiteId {
  if (provider == "claude") return "claude";
  if (provider == "gemini") return "gemini";
  if (provider == "grok") return "grok";
  if (provider == "perplexity") return "perplexity";
  if (provider == "deepseek") return "deepseek";
  if (provider == "duck") return "duck";
  if (provider == "arena") return "arena";

  return "chatgpt";
}

function readAskTarget(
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

  const query = conversationChoice.conversationId;
  const hasQuery =
    conversationChoice.startNew == false && query != null && query.length > 0;

  if (hasQuery) target.query = query;

  const tools = readAskTools(flags);

  if (tools != null) target.tools = tools;

  return target;
}

function readAskTools(flags: CliOptionValues): AskTools | undefined {
  const filePath = flags.file;
  const hasFile = filePath != null && filePath.length > 0;
  const hasTool =
    flags.search == true ||
    flags.image == true ||
    flags.research == true ||
    hasFile;

  if (hasTool == false) return undefined;

  const tools: AskTools = {
    search: flags.search == true,
    image: flags.image == true,
    research: flags.research == true,
  };

  if (filePath != null && filePath.length > 0) tools.filePath = filePath;

  return tools;
}

function needsTerminal(prompt: string | undefined, asJson: boolean): boolean {
  const hasPrompt = prompt != null;

  if (hasPrompt) return false;

  return isJsonOutput(asJson);
}

function isJsonOutput(asJson: boolean): boolean {
  if (asJson) return true;
  return process.stdin.isTTY == false;
}

function isExitPrompt(prompt: string): boolean {
  const isExitCommand = prompt == "/exit";

  if (isExitCommand) return true;

  return prompt == "/quit";
}

function readProvidedPrompt(candidate: string | undefined): string | undefined {
  if (candidate == null) return undefined;

  const isEmpty = candidate.length == 0;

  if (isEmpty) return undefined;

  return candidate;
}

function readTimeout(candidate: string | undefined): number | undefined {
  if (candidate == null) return undefined;

  const timeoutMs = Number(candidate);
  const isInteger = Number.isInteger(timeoutMs);

  if (isInteger == false) throw new Error(`Invalid timeout: ${candidate}`);

  const isPositive = timeoutMs > 0;

  if (isPositive == false) throw new Error(`Invalid timeout: ${candidate}`);

  return timeoutMs;
}
