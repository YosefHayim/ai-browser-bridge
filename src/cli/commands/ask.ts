// Runs the ask command in the terminal.
// One prompt prints the reply as JSON, and an open terminal keeps the same conversation while the reply grows.

import type { Interface } from "node:readline/promises";
import type { AskTarget, AskTools, ChatReply } from "@/chat/ask-chatgpt.ts";
import type { DetachedAsk } from "@/chat/detached-ask-chatgpt.ts";
import {
  type RememberedConversation,
  rememberConversation,
} from "@/chat/remembered-conversation.ts";
import {
  type AskLimits,
  askDetachedThroughChromeHold,
  askThroughChromeHold,
  type HeldAsk,
} from "@/chrome-hold/chrome-hold.ts";
import {
  type BackgroundWaitRequest,
  startBackgroundWait,
} from "@/cli/background-wait.ts";
import {
  hasReplyNoticeTarget,
  pickAnswerPath,
  pickReplyNoticeTargets,
} from "@/cli/reply-notice.ts";
import { getSettings, type ResolvedSettings } from "@/cli/settings.ts";
import { pickErrorReason } from "@/common/error-reason.ts";
import { writePrivateFile } from "@/common/private-file.ts";
import {
  removeControlCharacters,
  removeTerminalControls,
} from "@/common/terminal-controls.ts";
import {
  openNamedSite,
  requireChatGptCommand,
} from "@/providers/sites/open-site.ts";
import { refuseSiteTool } from "@/providers/sites/site-capabilities.ts";
import type { CliOptionValues } from "../parse-args.ts";
import { WaitingDots } from "../waiting-dots.ts";
import { TerminalReplyPrinter } from "./terminal-reply.ts";

export interface AskConversationChoice {
  conversationId?: string;
  startNew: boolean;
}

export function pickAskConversation(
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
  const timeoutMs = pickTimeout(flags.timeout);
  const providedPrompt = pickProvidedPrompt(prompt);

  refuseDotFlags(flags, providedPrompt);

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

  const conversationChoice = pickAskConversation(flags);
  let answerPath: string | undefined;

  if (flags.out != null) answerPath = await pickAnswerPath(flags.out);

  const settings = await getSettings(flags);
  const hasProvidedPrompt = providedPrompt != null;

  if (hasProvidedPrompt) {
    refuseExtraAskFlags(flags);

    const waitingDots = new WaitingDots();

    waitingDots.start();

    try {
      const holdAnswer = await askThroughChromeHold(
        createHeldAsk(
          settings,
          providedPrompt,
          timeoutMs,
          undefined,
          pickAskTarget(flags, conversationChoice),
          conversationChoice.startNew,
        ),
        undefined,
        flags.provider,
      );

      if (answerPath == null) {
        console.log(JSON.stringify(holdAnswer.reply, null, 2));
      } else {
        await saveAskReply(holdAnswer.reply, answerPath);
      }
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

// Sends the prompt, prints the saved chat's id, and leaves the reply to
// bridge wait. A background wait starts only when something must happen when
// the reply ends: --out, --on-done, or a webhook.
async function runDetachedAsk(
  flags: CliOptionValues,
  prompt: string | undefined,
  timeoutMs: number | undefined,
): Promise<void> {
  requireChatGptCommand("ask --detach", flags.provider);

  if (prompt == null) throw new Error("ask --detach needs a prompt.");

  const conversationChoice = pickAskConversation(flags);
  const hasConversation = conversationChoice.conversationId != null;
  const hasChosenChat = conversationChoice.startNew || hasConversation;

  if (hasChosenChat == false) {
    throw new Error(
      "ask --detach needs --new or --conversation <id>, so the reply goes to a chat you can wait for.",
    );
  }

  refuseExtraAskFlags(flags);

  if (flags.image == true) {
    throw new Error(
      "ask --detach cannot make images. bridge wait reads text replies.",
    );
  }

  const noticeTargets = await pickReplyNoticeTargets(flags);
  let answerPath: string | undefined;

  if (flags.out != null) answerPath = await pickAnswerPath(flags.out);

  const startsBackgroundWait =
    answerPath != null || hasReplyNoticeTarget(noticeTargets);

  if (timeoutMs != null && startsBackgroundWait == false) {
    throw new Error(
      "ask --detach does not wait, so --timeout has nothing to limit. Pass it to bridge wait <id>.",
    );
  }

  const settings = await getSettings(flags);
  const heldAsk = createHeldAsk(
    settings,
    prompt,
    undefined,
    undefined,
    pickAskTarget(flags, conversationChoice),
    conversationChoice.startNew,
  );

  heldAsk.limits.detach = true;

  const waitingDots = new WaitingDots();
  let detachedAsk: DetachedAsk;

  waitingDots.start();

  try {
    detachedAsk = await askDetachedThroughChromeHold(heldAsk);
  } finally {
    waitingDots.stop();
  }

  if (startsBackgroundWait == false) {
    console.log(JSON.stringify(detachedAsk, null, 2));
    return;
  }

  let waitLog: string;

  try {
    const waitRequest: BackgroundWaitRequest = {
      conversation: detachedAsk.conversation,
      noticeTargets,
      settings,
    };

    if (timeoutMs != null) waitRequest.timeoutMs = timeoutMs;
    if (answerPath != null) waitRequest.answerPath = answerPath;

    waitLog = await startBackgroundWait(waitRequest);
  } catch (error: unknown) {
    // The prompt is already sent, so its id is printed before the error.
    console.log(JSON.stringify(detachedAsk, null, 2));

    const reason = removeTerminalControls(pickErrorReason(error));

    throw new Error(
      `The prompt was sent, but the background wait did not start (${reason}). Run bridge wait ${detachedAsk.conversation}.`,
      { cause: error },
    );
  }

  console.log(JSON.stringify({ ...detachedAsk, waitLog }, null, 2));
}

// Saves the reply as it came, with its line breaks and code fences, and prints
// only where it went. When the file cannot be saved, the reply is printed so it
// is never lost.
export async function saveAskReply(
  reply: ChatReply,
  answerPath: string,
): Promise<void> {
  try {
    await writePrivateFile(answerPath, removeControlCharacters(reply.reply));
  } catch (error: unknown) {
    console.log(JSON.stringify(reply, null, 2));

    throw new Error(
      `The reply is printed above, but it could not be saved to ${answerPath} (${pickErrorReason(error)}).`,
      { cause: error },
    );
  }

  const savedReply: Omit<ChatReply, "reply"> & { file: string } = {
    provider: reply.provider,
    file: answerPath,
    conversationUrl: reply.conversationUrl,
  };

  if (reply.choices != null) savedReply.choices = reply.choices;

  console.log(JSON.stringify(savedReply));
}

// These flags act when a reply ends, so only a detached ask or bridge wait
// can use them. --out is the exception: a plain ask saves its reply there.
function refuseWaitFlagsWithoutDetach(flags: CliOptionValues): void {
  const hasWaitFlag =
    flags.onDone != null ||
    flags.webhook != null ||
    flags.webhookAnswer == true;

  if (hasWaitFlag) {
    throw new Error(
      "--on-done and --webhook work with ask --detach or bridge wait.",
    );
  }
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

  const site = openNamedSite(flags.provider);
  var promptLabel = "chatgpt";

  if (site.id != "chatgpt") {
    promptLabel = site.id;
  }

  console.log(
    `${site.label} is ready. Type /new for a new conversation, or /exit to leave.`,
  );

  while (true) {
    const typedPrompt = (await readline.question(`${promptLabel}> `)).trim();
    const isExitRequested = isExitPrompt(typedPrompt);

    if (isExitRequested) break;

    const isNewConversation = typedPrompt == "/new";

    if (isNewConversation) {
      startNew = true;
      pendingQuery = undefined;
      console.log(`Next prompt starts a new ${site.label} conversation.`);
      continue;
    }

    const isPromptEmpty = typedPrompt.length == 0;

    if (isPromptEmpty) continue;

    const turnStartsNew = startNew;
    const target = pickAskTarget(flags, {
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
      const holdAnswer = await askThroughChromeHold(
        createHeldAsk(
          settings,
          typedPrompt,
          timeoutMs,
          conversationId,
          target,
          turnStartsNew,
        ),
        printer,
        flags.provider,
      );

      rememberConversation(active, holdAnswer.reply.conversationUrl);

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

export function createHeldAsk(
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
    prompt,
    target,
    limits,
  };
}

// Dot is one ongoing thread on ChatGPT's own page. It has no new chat, no chosen
// chat, no model or tool menu, and no detached reply yet.
export function refuseDotFlags(
  flags: CliOptionValues,
  prompt: string | undefined,
): void {
  if (flags.dot != true) return;

  const isOtherSite = flags.provider != null && flags.provider != "chatgpt";

  if (isOtherSite) throw new Error("--dot stays on ChatGPT.");

  const hasConversation =
    flags.conversation != null && flags.conversation.length > 0;

  if (flags.startNew || hasConversation) {
    throw new Error(
      "--dot opens Dot's own page, so it does not take --new or --conversation.",
    );
  }

  if (flags.detach) throw new Error("--dot does not work with --detach yet.");

  if (prompt == null) throw new Error("ask --dot needs a prompt.");

  const refusedFlags: string[] = [];

  if (flags.model != null && flags.model.length > 0)
    refusedFlags.push("--model");
  if (flags.reasoning != null && flags.reasoning.length > 0) {
    refusedFlags.push("--reasoning");
  }
  if (flags.mode != null && flags.mode.length > 0) refusedFlags.push("--mode");
  if (flags.stop == true) refusedFlags.push("--stop");
  if (flags.file != null && flags.file.length > 0) refusedFlags.push("--file");
  if (flags.search == true) refusedFlags.push("--search");
  if (flags.image == true) refusedFlags.push("--image");
  if (flags.research == true) refusedFlags.push("--research");

  const hasRefusedFlag = refusedFlags.length > 0;

  if (hasRefusedFlag) {
    throw new Error(`--dot does not take ${refusedFlags.join(", ")}.`);
  }
}

export function refuseExtraAskFlags(flags: CliOptionValues): void {
  const site = openNamedSite(flags.provider);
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

function pickAskTarget(
  flags: CliOptionValues,
  conversationChoice: AskConversationChoice,
): AskTarget {
  const target: AskTarget = {};

  if (flags.dot == true) target.dot = true;

  if (flags.model != null && flags.model.length > 0) {
    target.model = flags.model;
  }

  if (flags.reasoning != null && flags.reasoning.length > 0) {
    target.reasoning = flags.reasoning;
  }

  if (flags.stop == true) target.stop = true;

  if (flags.mode != null && flags.mode.length > 0) {
    target.mode = flags.mode;
  }

  const query = conversationChoice.conversationId;
  const hasQuery =
    conversationChoice.startNew == false && query != null && query.length > 0;

  if (hasQuery) target.query = query;

  const tools = pickAskTools(flags);

  if (tools != null) target.tools = tools;

  return target;
}

function pickAskTools(flags: CliOptionValues): AskTools | undefined {
  const filePaths = flags.file;
  const hasFile = filePaths != null && filePaths.length > 0;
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

  if (hasFile && filePaths != null) tools.filePaths = filePaths;

  return tools;
}

function isHeadlessWithoutPrompt(
  prompt: string | undefined,
  isForScripts: boolean,
): boolean {
  const hasPrompt = prompt != null;

  if (hasPrompt) return false;
  if (isForScripts) return true;

  return process.stdin.isTTY == false;
}

function isExitPrompt(prompt: string): boolean {
  const isExitCommand = prompt == "/exit";

  if (isExitCommand) return true;

  return prompt == "/quit";
}

function pickProvidedPrompt(candidate: string | undefined): string | undefined {
  if (candidate == null) return undefined;

  const isEmpty = candidate.length == 0;

  if (isEmpty) return undefined;

  return candidate;
}

export function pickTimeout(candidate: string | undefined): number | undefined {
  if (candidate == null) return undefined;

  const timeoutMs = Number(candidate);
  const isInteger = Number.isInteger(timeoutMs);

  if (isInteger == false) throw new Error(`Invalid timeout: ${candidate}`);

  const isPositive = timeoutMs > 0;

  if (isPositive == false) throw new Error(`Invalid timeout: ${candidate}`);

  return timeoutMs;
}
