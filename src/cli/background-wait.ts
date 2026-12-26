// Starts bridge wait in the background after ask --detach, so the answer is
// saved and the hooks run even after the terminal closes. Its words go to a
// private log file, because nobody is there to read them.

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReplyNoticeTargets } from "@/cli/reply-notice.ts";
import { type ResolvedSettings, webhookUrlVariable } from "@/cli/settings.ts";
import { createBridgeFolder } from "@/common/private-folder.ts";

const ownerOnlyFileMode = 0o600;

export interface BackgroundWaitRequest {
  conversation: string;
  // The words after "bridge" that start the wait. A Dot task uses ["dot", "wait"].
  commandWords?: readonly string[];
  timeoutMs?: number;
  answerPath?: string;
  noticeTargets: ReplyNoticeTargets;
  settings: ResolvedSettings;
}

// Resolves the log path once the background wait is running.
export async function startBackgroundWait(
  waitRequest: BackgroundWaitRequest,
): Promise<string> {
  const logFolder = join(homedir(), ".ai-browser-bridge", "wait-logs");

  await createBridgeFolder(logFolder);

  const logPath = join(logFolder, `wait-${randomBytes(8).toString("hex")}.log`);
  // wx: a file already at this path is never reused or followed.
  const logFile = await open(logPath, "wx", ownerOnlyFileMode);

  try {
    const waitEnvironment = { ...process.env };
    const webhookUrl = waitRequest.noticeTargets.webhookUrl;

    // The address may hold a secret, so it goes in the environment, where
    // other users cannot read it, instead of on the command line.
    delete waitEnvironment[webhookUrlVariable];

    if (webhookUrl != null) {
      waitEnvironment[webhookUrlVariable] = webhookUrl.href;
    }

    const waitRun = spawn(process.execPath, listWaitArguments(waitRequest), {
      detached: true,
      windowsHide: true,
      stdio: ["ignore", logFile.fd, logFile.fd],
      env: waitEnvironment,
    });

    await once(waitRun, "spawn");
    waitRun.unref();
  } finally {
    await logFile.close();
  }

  return logPath;
}

export function listWaitArguments(
  waitRequest: BackgroundWaitRequest,
): string[] {
  const commandWords = waitRequest.commandWords ?? ["wait"];
  const waitArguments = [...listBridgeEntry(), ...commandWords];
  const { timeoutMs, answerPath, noticeTargets, settings } = waitRequest;

  if (timeoutMs != null) {
    waitArguments.push(`--timeout=${timeoutMs}`);
  }

  if (answerPath != null) {
    waitArguments.push(`--out=${answerPath}`);
  }

  if (noticeTargets.onDoneProgram != null) {
    waitArguments.push(`--on-done=${noticeTargets.onDoneProgram}`);
  }

  if (noticeTargets.sendsAnswerToWebhook) {
    waitArguments.push("--webhook-answer");
  }

  if (settings.debugPort != null) {
    waitArguments.push(`--debug-port=${settings.debugPort}`);
  }

  if (settings.cdpUrl != null) {
    waitArguments.push(`--cdp-url=${settings.cdpUrl}`);
  }

  // "--" ends the flags, so the id can never be read as one.
  waitArguments.push("--", waitRequest.conversation);

  return waitArguments;
}

// From source the CLI is TypeScript and runs through tsx. The npm package
// runs the built main.mjs that sits beside this file.
function listBridgeEntry(): string[] {
  const isRunningFromTypeScript = import.meta.url.endsWith(".ts");

  if (isRunningFromTypeScript) {
    const packageRoot = fileURLToPath(new URL("../..", import.meta.url));
    const tsxCli = join(packageRoot, "node_modules", "tsx", "dist", "cli.mjs");

    return [tsxCli, fileURLToPath(new URL("./main.ts", import.meta.url))];
  }

  return [fileURLToPath(new URL("./main.mjs", import.meta.url))];
}
