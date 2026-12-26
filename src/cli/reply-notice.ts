// Tells a program or a web address that a waited ChatGPT reply has ended.
// The program runs with no shell and gets the facts as environment variables,
// so an answer or a conversation id can never run as a command.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, constants } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { getWebhookUrlSetting, webhookUrlVariable } from "@/cli/settings.ts";
import { getErrorReason } from "@/common/error-reason.ts";
import { removeTerminalControls } from "@/common/terminal-controls.ts";
import type { CliOptionValues } from "./parse-args.ts";

// The on-done program may run this long before it is asked to stop, and is
// killed when it still runs this much later.
const onDoneTimeoutMilliseconds = 300_000;
const onDoneStopGraceMilliseconds = 5_000;
const webhookTimeoutMilliseconds = 10_000;
const loopbackHostnames = ["localhost", "127.0.0.1", "[::1]"];

export type ReplyEndStatus = "done" | "failed" | "timeout" | "error";

export interface ReplyNoticeTargets {
  onDoneProgram?: string;
  webhookUrl?: URL;
  sendsAnswerToWebhook: boolean;
}

export interface FinishedReply {
  conversation: string;
  status: ReplyEndStatus;
  answer?: string;
  answerPath?: string;
}

interface WebhookNotice {
  conversation: string;
  status: ReplyEndStatus;
  answerPath?: string;
  answer?: string;
}

// Checks every target before anything is sent, so a typo fails at once
// instead of after a reply that took half an hour.
export async function readReplyNoticeTargets(
  flags: CliOptionValues,
): Promise<ReplyNoticeTargets> {
  const noticeTargets: ReplyNoticeTargets = {
    sendsAnswerToWebhook: flags.webhookAnswer == true,
  };
  let typedWebhookUrl = flags.webhook;

  if (typedWebhookUrl == null) {
    typedWebhookUrl = getWebhookUrlSetting();
  }

  if (typedWebhookUrl != null) {
    noticeTargets.webhookUrl = requireWebhookUrl(typedWebhookUrl);
  }

  const isAnswerWithoutWebhook =
    noticeTargets.sendsAnswerToWebhook && noticeTargets.webhookUrl == null;

  if (isAnswerWithoutWebhook) {
    throw new Error("--webhook-answer needs --webhook.");
  }

  if (flags.onDone != null) {
    noticeTargets.onDoneProgram = await requireOnDoneProgram(flags.onDone);
  }

  return noticeTargets;
}

export function hasReplyNoticeTarget(
  noticeTargets: ReplyNoticeTargets,
): boolean {
  return (
    noticeTargets.onDoneProgram != null || noticeTargets.webhookUrl != null
  );
}

// Plain http would show the notice to anyone on the network, so it is allowed
// only on this computer. A name and password in the address would be sent and
// logged, and a #part never reaches the server, so both are refused.
export function requireWebhookUrl(typedWebhookUrl: string): URL {
  const canReadUrl = URL.canParse(typedWebhookUrl);

  if (canReadUrl == false) {
    throw new Error("Pass a whole https address to --webhook.");
  }

  const webhookUrl = new URL(typedWebhookUrl);
  const hasSignIn =
    webhookUrl.username.length > 0 || webhookUrl.password.length > 0;

  if (hasSignIn) {
    throw new Error(
      "Put the webhook's secret in its path or query, not as a name and password.",
    );
  }

  const hasHashPart =
    webhookUrl.hash.length > 0 || typedWebhookUrl.includes("#");

  if (hasHashPart) {
    throw new Error("A webhook address cannot have a # part.");
  }

  const isHttps = webhookUrl.protocol == "https:";

  if (isHttps) {
    return webhookUrl;
  }

  const isLoopbackHttp =
    webhookUrl.protocol == "http:" &&
    loopbackHostnames.includes(webhookUrl.hostname);

  if (isLoopbackHttp) {
    return webhookUrl;
  }

  throw new Error(
    "--webhook needs an https address. http works only for localhost.",
  );
}

// The answer file is checked before the wait starts, so a wrong folder fails now
// instead of after a reply that took half an hour.
export async function requireAnswerPath(typedPath: string): Promise<string> {
  const answerPath = resolve(typedPath);

  try {
    await access(dirname(answerPath), constants.W_OK);
  } catch {
    throw new Error(`--out cannot write to the folder of ${answerPath}.`);
  }

  return answerPath;
}

// A program given as a path must exist and be runnable now. A bare name is
// found on PATH when it runs, the same way a shell finds it.
export async function requireOnDoneProgram(
  typedProgram: string,
): Promise<string> {
  const program = typedProgram.trim();
  const isProgramMissing = program.length == 0;

  if (isProgramMissing) {
    throw new Error("Pass a program to --on-done.");
  }

  const isPath = program.includes("/") || program.includes(sep);

  if (isPath == false) {
    return program;
  }

  const programPath = resolve(program);

  try {
    await access(programPath, constants.X_OK);
  } catch {
    throw new Error(
      `--on-done cannot run ${programPath}. Check the path and that it can run.`,
    );
  }

  return programPath;
}

// A notice that fails prints a warning and leaves the exit code alone, so a
// broken hook never hides that the reply itself is done.
export async function sendReplyNotices(
  noticeTargets: ReplyNoticeTargets,
  finishedReply: FinishedReply,
): Promise<void> {
  const onDoneProgram = noticeTargets.onDoneProgram;

  if (onDoneProgram != null) {
    try {
      await runOnDoneProgram(onDoneProgram, finishedReply);
    } catch (error: unknown) {
      warnNoticeFailure(`--on-done could not run ${onDoneProgram}`, error);
    }
  }

  const webhookUrl = noticeTargets.webhookUrl;

  if (webhookUrl != null) {
    try {
      await postReplyWebhook(
        webhookUrl,
        noticeTargets.sendsAnswerToWebhook,
        finishedReply,
      );
    } catch (error: unknown) {
      // Only the origin is shown: the path or query may hold the hook's secret.
      warnNoticeFailure(
        `Could not reach the webhook at ${webhookUrl.origin}`,
        error,
      );
    }
  }
}

async function runOnDoneProgram(
  onDoneProgram: string,
  finishedReply: FinishedReply,
): Promise<void> {
  const programEnvironment = { ...process.env };

  // The webhook address may hold a secret the program has no need for.
  delete programEnvironment[webhookUrlVariable];
  delete programEnvironment["BRIDGE_ANSWER_PATH"];
  programEnvironment["BRIDGE_CONVERSATION"] = finishedReply.conversation;
  programEnvironment["BRIDGE_STATUS"] = finishedReply.status;

  if (finishedReply.answerPath != null) {
    programEnvironment["BRIDGE_ANSWER_PATH"] = finishedReply.answerPath;
  }

  // stdout goes to stderr too, so wait --json keeps clean JSON on stdout.
  const onDoneRun = spawn(onDoneProgram, [], {
    shell: false,
    windowsHide: true,
    stdio: ["ignore", 2, 2],
    env: programEnvironment,
  });
  // A program that ignores SIGTERM would keep the wait open for ever.
  const stopTimer = setTimeout(function askOnDoneToStop() {
    onDoneRun.kill("SIGTERM");
  }, onDoneTimeoutMilliseconds);
  const forceStopTimer = setTimeout(function forceOnDoneToStop() {
    onDoneRun.kill("SIGKILL");
  }, onDoneTimeoutMilliseconds + onDoneStopGraceMilliseconds);
  let exitCode: unknown;
  let stopSignal: unknown;

  try {
    [exitCode, stopSignal] = await once(onDoneRun, "close");
  } finally {
    clearTimeout(stopTimer);
    clearTimeout(forceStopTimer);
  }

  if (stopSignal != null) {
    console.error(
      removeTerminalControls(
        `--on-done ${onDoneProgram} was stopped by ${String(stopSignal)}. It may run for 5 minutes.`,
      ),
    );
    return;
  }

  if (exitCode != 0) {
    console.error(
      removeTerminalControls(
        `--on-done ${onDoneProgram} ended with exit code ${String(exitCode)}.`,
      ),
    );
  }
}

async function postReplyWebhook(
  webhookUrl: URL,
  sendsAnswerToWebhook: boolean,
  finishedReply: FinishedReply,
): Promise<void> {
  const webhookNotice: WebhookNotice = {
    conversation: finishedReply.conversation,
    status: finishedReply.status,
  };

  if (finishedReply.answerPath != null) {
    webhookNotice.answerPath = finishedReply.answerPath;
  }

  if (sendsAnswerToWebhook && finishedReply.answer != null) {
    webhookNotice.answer = finishedReply.answer;
  }

  // A redirect could carry the notice to an address nobody checked.
  const webhookReply = await fetch(webhookUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(webhookNotice),
    redirect: "error",
    signal: AbortSignal.timeout(webhookTimeoutMilliseconds),
  });

  await webhookReply.body?.cancel();

  if (webhookReply.ok == false) {
    console.error(
      `The webhook at ${webhookUrl.origin} answered HTTP ${webhookReply.status}.`,
    );
  }
}

function warnNoticeFailure(warning: string, error: unknown): void {
  const reason = getErrorReason(error);

  console.error(removeTerminalControls(`${warning}: ${reason}`));
}
