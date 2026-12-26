// Runs the ask command in the terminal.
// One prompt prints the reply as JSON, and an open terminal keeps the same conversation while the reply grows.

import type { Interface } from "node:readline/promises";
import { askBackgroundChrome } from "@/background-chrome/send-call.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import { requireAnswerPath } from "@/cli/reply-notice.ts";
import { getSettings, type ResolvedSettings } from "@/cli/settings.ts";
import { WaitingDots } from "@/cli/waiting-dots.ts";
import {
  refuseWaitFlagsWithoutDetach,
  runDetachedAsk,
  saveAskReply,
} from "./detached.ts";
import { isHeadlessWithoutPrompt, runInteractiveAsk } from "./interactive.ts";
import {
  type AskConversationChoice,
  createAskRequest,
  readAskConversation,
  readAskTarget,
  refuseExtraAskFlags,
} from "./request.ts";
import { readTimeout } from "./timeout.ts";

interface OnePromptAsk {
  settings: ResolvedSettings;
  prompt: string;
  timeoutMs: number | undefined;
  flags: CliOptionValues;
  conversationChoice: AskConversationChoice;
  answerPath: string | undefined;
}

export async function runAsk(
  flags: CliOptionValues,
  prompt: string | undefined,
  readline: Interface,
): Promise<void> {
  const timeoutMs = readTimeout(flags.timeout);
  const providedPrompt = readProvidedPrompt(prompt);

  if (flags.detach) {
    await runDetachedAsk(flags, providedPrompt, timeoutMs);
    return;
  }

  refuseWaitFlagsWithoutDetach(flags);

  const hasAnswerFile = flags.out != null;
  const isAnswerFileMissingPrompt = hasAnswerFile && providedPrompt == null;

  if (isAnswerFileMissingPrompt) {
    throw new Error(
      "ask --out saves one reply, so it needs a prompt. The interactive chat does not take it.",
    );
  }

  const isAskMissingPrompt = isHeadlessWithoutPrompt(
    providedPrompt,
    flags.asJson,
  );

  if (isAskMissingPrompt) {
    throw new Error(
      "Interactive ask needs a terminal. Pass a prompt or pipe text into --prompt.",
    );
  }

  const conversationChoice = readAskConversation(flags);
  let answerPath: string | undefined;

  if (flags.out != null) {
    answerPath = await requireAnswerPath(flags.out);
  }

  const settings = await getSettings(flags);
  const hasProvidedPrompt = providedPrompt != null;

  if (hasProvidedPrompt) {
    await askOnePrompt({
      settings,
      prompt: providedPrompt,
      timeoutMs,
      flags,
      conversationChoice,
      answerPath,
    });

    return;
  }

  await runInteractiveAsk({
    settings,
    timeoutMs,
    readline,
    conversationChoice,
    flags,
  });
}

async function askOnePrompt({
  settings,
  prompt,
  timeoutMs,
  flags,
  conversationChoice,
  answerPath,
}: OnePromptAsk): Promise<void> {
  refuseExtraAskFlags(flags);

  const waitingDots = new WaitingDots();

  waitingDots.start();

  try {
    const chromeAnswer = await askBackgroundChrome(
      createAskRequest(
        settings,
        prompt,
        timeoutMs,
        undefined,
        readAskTarget(flags, conversationChoice),
        conversationChoice.startNew,
      ),
      undefined,
      flags.provider,
    );

    if (answerPath == null) {
      console.log(JSON.stringify(chromeAnswer.reply, null, 2));
    } else {
      await saveAskReply(chromeAnswer.reply, answerPath);
    }
  } finally {
    waitingDots.stop();
  }
}

function readProvidedPrompt(candidate: string | undefined): string | undefined {
  if (candidate == null) {
    return undefined;
  }

  const isEmpty = candidate.length == 0;

  if (isEmpty) {
    return undefined;
  }

  return candidate;
}
