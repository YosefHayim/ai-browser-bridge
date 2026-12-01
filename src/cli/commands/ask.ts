// Runs the ask command in the terminal.
// One prompt prints the reply as JSON, and an open terminal keeps the same conversation while the reply grows.

import type { Interface } from "node:readline/promises";
import { PlaywrightChromeController } from "@/browser/attach-chrome.ts";
import type { AskTarget, ChatAskSetup } from "@/chat/ask-chatgpt.ts";
import { askChatGpt, createChatAsk } from "@/chat/ask-chatgpt.ts";
import {
  type RememberedConversation,
  rememberConversation,
} from "@/chat/remembered-conversation.ts";
import { ChatGptProvider } from "@/providers/chatgpt/provider.ts";
import { readSettings } from "@/settings.ts";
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
  const browser = await PlaywrightChromeController.connect(settings);

  try {
    const provider = new ChatGptProvider();
    const askServices: ChatAskSetup = {
      browser,
      provider,
      repoRoot: settings.repoPath,
    };

    const hasProvidedPrompt = providedPrompt != null;

    if (hasProvidedPrompt) {
      const waitingDots = new WaitingDots();

      waitingDots.start();

      try {
        const chatReply = await askChatGpt(
          askServices,
          createChatAsk(
            providedPrompt,
            undefined,
            conversationChoice.startNew,
            timeoutMs,
            undefined,
          ),
          "terminal",
          readAskTarget(flags, conversationChoice),
        );

        console.log(JSON.stringify(chatReply, null, 2));
      } finally {
        waitingDots.stop();
      }

      return;
    }

    await runInteractiveAsk(
      askServices,
      timeoutMs,
      readline,
      conversationChoice,
      flags,
    );
  } finally {
    await browser.disconnect();
  }
}

async function runInteractiveAsk(
  askServices: ChatAskSetup,
  timeoutMs: number | undefined,
  readline: Interface,
  conversationChoice: AskConversationChoice,
  flags: CliOptionValues,
): Promise<void> {
  const active: RememberedConversation = {};
  var pendingQuery = conversationChoice.conversationId;
  var startNew = conversationChoice.startNew;
  var conversationId: string | undefined;

  console.log(
    "ChatGPT is ready. Type /new for a new conversation, or /exit to leave.",
  );

  while (true) {
    const promptFromReader = (await readline.question("chatgpt> ")).trim();
    const isExitRequested = isExitPrompt(promptFromReader);

    if (isExitRequested) break;

    const isNewConversation = promptFromReader == "/new";

    if (isNewConversation) {
      startNew = true;
      pendingQuery = undefined;
      console.log("Next prompt starts a new ChatGPT conversation.");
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
      const chatReply = await askChatGpt(
        askServices,
        createChatAsk(
          promptFromReader,
          conversationId,
          turnStartsNew,
          timeoutMs,
          printer,
        ),
        "terminal",
        target,
      );
      rememberConversation(active, chatReply.conversationUrl);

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

  return target;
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
