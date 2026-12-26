// The interactive ask keeps one conversation open in the terminal, until the
// user leaves. A run without a terminal cannot use it.

import type { Interface } from "node:readline/promises";
import type { AskRequest } from "@/background-chrome/call.ts";
import { askBackgroundChrome } from "@/background-chrome/send-call.ts";
import type { AskTarget } from "@/chat/ask-chatgpt.ts";
import {
  type RememberedConversation,
  rememberConversation,
} from "@/chat/remembered-conversation.ts";
import { TerminalReplyPrinter } from "@/cli/commands/terminal-reply.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import type { ResolvedSettings } from "@/cli/settings.ts";
import { WaitingDots } from "@/cli/waiting-dots.ts";
import { getSiteByName } from "@/providers/sites/site-by-name.ts";
import {
  type AskConversationChoice,
  createAskRequest,
  readAskTarget,
  refuseExtraAskFlags,
} from "./request.ts";

interface InteractiveAsk {
  settings: ResolvedSettings;
  timeoutMs: number | undefined;
  readline: Interface;
  conversationChoice: AskConversationChoice;
  flags: CliOptionValues;
}

interface TypedTurn {
  flags: CliOptionValues;
  startNew: boolean;
  active: RememberedConversation;
  pendingQuery: string | undefined;
}

export async function runInteractiveAsk({
  settings,
  timeoutMs,
  readline,
  conversationChoice,
  flags,
}: InteractiveAsk): Promise<void> {
  const active: RememberedConversation = {};
  let pendingQuery = conversationChoice.conversationId;
  let startNew = conversationChoice.startNew;

  refuseExtraAskFlags(flags);

  const site = getSiteByName(flags.provider);
  let promptLabel = "chatgpt";

  if (site.id != "chatgpt") {
    promptLabel = site.id;
  }

  console.log(
    `${site.label} is ready. Type /new for a new conversation, or /exit to leave.`,
  );

  while (true) {
    const typedPrompt = (await readline.question(`${promptLabel}> `)).trim();
    const isExitRequested = isExitPrompt(typedPrompt);

    if (isExitRequested) {
      break;
    }

    const isNewConversation = typedPrompt == "/new";

    if (isNewConversation) {
      startNew = true;
      pendingQuery = undefined;
      console.log(`Next prompt starts a new ${site.label} conversation.`);
      continue;
    }

    const isPromptEmpty = typedPrompt.length == 0;

    if (isPromptEmpty) {
      continue;
    }

    const turnStartsNew = startNew;
    const { target, conversationId } = chooseTurnTarget({
      flags,
      startNew: turnStartsNew,
      active,
      pendingQuery,
    });

    startNew = false;

    await printTypedReply({
      createRequest: function createTurnRequest() {
        return createAskRequest(
          settings,
          typedPrompt,
          timeoutMs,
          conversationId,
          target,
          turnStartsNew,
        );
      },
      provider: flags.provider,
      active,
    });
  }
}

// Picks which chat this turn goes to: a new one, the one from the last reply,
// or the one named by --conversation.
function chooseTurnTarget({
  flags,
  startNew,
  active,
  pendingQuery,
}: TypedTurn): {
  target: AskTarget;
  conversationId: string | undefined;
} {
  const target = readAskTarget(flags, { startNew });
  let conversationId: string | undefined;

  if (startNew) {
    delete active.conversationId;
  } else if (active.conversationId != null) {
    conversationId = active.conversationId;
  } else if (pendingQuery != null) {
    target.query = pendingQuery;
  }

  return { target, conversationId };
}

// A failed turn prints its error, so the chat stays open.
async function printTypedReply({
  createRequest,
  provider,
  active,
}: {
  createRequest: () => AskRequest;
  provider: CliOptionValues["provider"];
  active: RememberedConversation;
}): Promise<void> {
  const waitingDots = new WaitingDots();
  const printer = new TerminalReplyPrinter(waitingDots);

  waitingDots.start();

  try {
    const chromeAnswer = await askBackgroundChrome(
      createRequest(),
      printer,
      provider,
    );

    rememberConversation(active, chromeAnswer.reply.conversationUrl);

    process.stdout.write("\n\n");
  } catch (error) {
    let message = String(error);

    if (error instanceof Error) {
      message = error.message;
    }

    console.error({ error: message });
  } finally {
    waitingDots.stop();
  }
}

export function isHeadlessWithoutPrompt(
  prompt: string | undefined,
  isForScripts: boolean,
): boolean {
  const hasPrompt = prompt != null;

  if (hasPrompt) {
    return false;
  }

  if (isForScripts) {
    return true;
  }

  return process.stdin.isTTY == false;
}

function isExitPrompt(prompt: string): boolean {
  const isExitCommand = prompt == "/exit";

  if (isExitCommand) {
    return true;
  }

  return prompt == "/quit";
}
