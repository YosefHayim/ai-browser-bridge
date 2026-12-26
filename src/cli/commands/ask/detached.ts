// The detached ask sends the prompt and leaves the reply to bridge wait. Also
// holds how one reply is saved, and which flags need a detached ask.

import type { AskRequest } from "@/background-chrome/call.ts";
import { askBackgroundChromeDetached } from "@/background-chrome/send-call.ts";
import type { ChatReply } from "@/chat/ask-chatgpt.ts";
import type { DetachedAsk } from "@/chat/detached-ask-chatgpt.ts";
import {
  type BackgroundWaitRequest,
  startBackgroundWait,
} from "@/cli/background-wait.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import {
  hasReplyNoticeTarget,
  readReplyNoticeTargets,
  requireAnswerPath,
} from "@/cli/reply-notice.ts";
import { getSettings } from "@/cli/settings.ts";
import { WaitingDots } from "@/cli/waiting-dots.ts";
import { getErrorReason } from "@/common/error-reason.ts";
import { writePrivateFile } from "@/common/private-file.ts";
import {
  removeControlCharacters,
  removeTerminalControls,
} from "@/common/terminal-controls.ts";
import { requireChatGptCommand } from "@/providers/sites/site-by-name.ts";
import {
  type AskConversationChoice,
  createAskRequest,
  readAskConversation,
  readAskTarget,
  refuseExtraAskFlags,
} from "./request.ts";

// Sends the prompt, prints the saved chat's id, and leaves the reply to
// bridge wait. A background wait starts only when something must happen when
// the reply ends: --out, --on-done, or a webhook.
export async function runDetachedAsk(
  flags: CliOptionValues,
  prompt: string | undefined,
  timeoutMs: number | undefined,
): Promise<void> {
  requireChatGptCommand("ask --detach", flags.provider);

  if (prompt == null) {
    throw new Error("ask --detach needs a prompt.");
  }

  const conversationChoice = requireDetachedConversation(flags);
  const noticeTargets = await readReplyNoticeTargets(flags);
  let answerPath: string | undefined;

  if (flags.out != null) {
    answerPath = await requireAnswerPath(flags.out);
  }

  const startsBackgroundWait =
    answerPath != null || hasReplyNoticeTarget(noticeTargets);

  if (timeoutMs != null && startsBackgroundWait == false) {
    throw new Error(
      "ask --detach does not wait, so --timeout has nothing to limit. Pass it to bridge wait <id>.",
    );
  }

  const settings = await getSettings(flags);
  const askRequest = createAskRequest(
    settings,
    prompt,
    undefined,
    undefined,
    readAskTarget(flags, conversationChoice),
    conversationChoice.startNew,
  );

  askRequest.limits.detach = true;

  const detachedAsk = await sendDetachedAsk(askRequest);

  if (startsBackgroundWait == false) {
    console.log(JSON.stringify(detachedAsk, null, 2));
    return;
  }

  const waitRequest: BackgroundWaitRequest = {
    conversation: detachedAsk.conversation,
    noticeTargets,
    settings,
  };

  if (timeoutMs != null) {
    waitRequest.timeoutMs = timeoutMs;
  }

  if (answerPath != null) {
    waitRequest.answerPath = answerPath;
  }

  await startWaitForDetachedAsk(detachedAsk, waitRequest);
}

// A detached ask needs a chat that bridge wait can find, and a text reply.
function requireDetachedConversation(
  flags: CliOptionValues,
): AskConversationChoice {
  const conversationChoice = readAskConversation(flags);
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

  return conversationChoice;
}

async function sendDetachedAsk(askRequest: AskRequest): Promise<DetachedAsk> {
  const waitingDots = new WaitingDots();

  waitingDots.start();

  try {
    return await askBackgroundChromeDetached(askRequest);
  } finally {
    waitingDots.stop();
  }
}

async function startWaitForDetachedAsk(
  detachedAsk: DetachedAsk,
  waitRequest: BackgroundWaitRequest,
): Promise<void> {
  let waitLog: string;

  try {
    waitLog = await startBackgroundWait(waitRequest);
  } catch (error: unknown) {
    // The prompt is already sent, so its id is printed before the error.
    console.log(JSON.stringify(detachedAsk, null, 2));

    const reason = removeTerminalControls(getErrorReason(error));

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
      `The reply is printed above, but it could not be saved to ${answerPath} (${getErrorReason(error)}).`,
      { cause: error },
    );
  }

  const savedReply: Omit<ChatReply, "reply"> & { file: string } = {
    provider: reply.provider,
    file: answerPath,
    conversationUrl: reply.conversationUrl,
  };

  if (reply.choices != null) {
    savedReply.choices = reply.choices;
  }

  console.log(JSON.stringify(savedReply));
}

// These flags act when a reply ends, so only a detached ask or bridge wait
// can use them. --out is the exception: a plain ask saves its reply there.
export function refuseWaitFlagsWithoutDetach(flags: CliOptionValues): void {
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
