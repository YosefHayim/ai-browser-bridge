#!/usr/bin/env node

// Starts the bridge command the terminal asked for.
// It parses the arguments, runs that command, and prints a short error if the command fails.

import { createInterface, type Interface } from "node:readline/promises";
import { SHOW_CHROME_VARIABLE } from "@/browser/bridge-chrome.ts";
import {
  runConnector,
  runDownload,
  runLivePage,
  runRewind,
  runTasks,
} from "@/cli/commands/chat-actions.ts";
import { runDesignCommand } from "@/cli/commands/design.ts";
import { runFlowCommand } from "@/cli/commands/flow.ts";
import { runConversations } from "@/cli/commands/list-conversations.ts";
import { refuseSecretFiles } from "@/common/secret-file.ts";
import { removeTerminalControls } from "@/common/terminal-controls.ts";
import { getBridgeHelp, getCommandHelp } from "./command-help.ts";
import { runAsk } from "./commands/ask/command.ts";
import { runAskMany } from "./commands/ask-many/command.ts";
import { runAskSeries } from "./commands/ask-series/command.ts";
import { runCacheCommand, runChromeCommand } from "./commands/bridge-chrome.ts";
import { runDoctor } from "./commands/doctor.ts";
import { runDotAsk } from "./commands/dot/ask.ts";
import { runDot } from "./commands/dot/command.ts";
import { runProjects } from "./commands/projects.ts";
import { runRelay } from "./commands/relay/command.ts";
import { runRetry } from "./commands/retry.ts";
import { runSkill } from "./commands/skill.ts";
import { runStatus } from "./commands/status.ts";
import { runThread } from "./commands/thread.ts";
import { runWait } from "./commands/wait.ts";
import { parseCli, pickHelpTopic, pickPromptInvocation } from "./parse-args.ts";

let readlineInterface: Interface | undefined;

await main().catch(reportFailure);
readlineInterface?.close();

async function main(): Promise<void> {
  // Node argv starts with the executable and script path.
  const invocation = parseCli(process.argv.slice(2));
  const attachedFilePaths = invocation.flags.file;

  // An environment variable reaches the background helpers this command starts.
  if (invocation.flags.show) {
    process.env[SHOW_CHROME_VARIABLE] = "1";
  }

  if (attachedFilePaths != null) {
    await refuseSecretFiles(
      attachedFilePaths,
      invocation.flags.allowSecretFile ?? false,
    );
  }

  switch (invocation.command) {
    case "help": {
      const topic = pickHelpTopic(invocation.positionals);

      if (topic == null) {
        process.stdout.write(getBridgeHelp());
        return;
      }

      process.stdout.write(getCommandHelp(topic));
      return;
    }
    case "doctor":
      await runDoctor();
      return;
    case "status": {
      const isPageStatus = invocation.positionals[0] == "page";

      if (isPageStatus) {
        await runLivePage(invocation.flags, invocation.positionals.slice(1));
        return;
      }

      await runStatus();
      return;
    }
    case "ask":
      // ask --dot is dot add and dot wait in one call.
      if (invocation.flags.dot == true) {
        await runDotAsk(invocation.flags, pickPromptInvocation(invocation));
        return;
      }

      await runAsk(
        invocation.flags,
        pickPromptInvocation(invocation),
        getReadline(),
      );
      return;
    case "ask-many":
      await runAskMany(invocation.flags, invocation.positionals);
      return;
    case "ask-series":
      await runAskSeries(invocation.flags, invocation.positionals);
      return;
    case "relay":
      await runRelay(invocation.flags, invocation.positionals);
      return;
    case "conversations":
      await runConversations(invocation.flags, invocation.positionals);
      return;
    case "thread":
      await runThread(invocation.flags, invocation.positionals);
      return;
    case "retry":
      await runRetry(invocation.flags, invocation.positionals);
      return;
    case "wait":
      await runWait(invocation.flags, invocation.positionals);
      return;
    case "dot":
      await runDot(invocation.flags, invocation.positionals);
      return;
    case "projects":
      await runProjects(invocation.flags, invocation.positionals);
      return;
    case "tasks":
      await runTasks(invocation.flags, invocation.positionals);
      return;
    case "download":
      await runDownload(invocation.flags, invocation.positionals);
      return;
    case "rewind":
      await runRewind(invocation.flags, invocation.positionals);
      return;
    case "connector":
      await runConnector(invocation.flags, invocation.positionals);
      return;
    case "flow":
      await runFlowCommand(invocation.flags, invocation.positionals);
      return;
    case "design":
      await runDesignCommand(invocation.flags, invocation.positionals);
      return;
    case "skill":
      await runSkill(invocation.flags, invocation.positionals);
      return;
    case "chrome":
      await runChromeCommand(invocation.positionals);
      return;
    case "cache":
      await runCacheCommand(invocation.flags, invocation.positionals);
      return;
  }
}

function getReadline(): Interface {
  if (readlineInterface == null) {
    readlineInterface = createInterface({
      input: process.stdin,
      output: process.stderr,
    });
  }

  return readlineInterface;
}

function reportFailure(error: unknown): void {
  let message = String(error);

  if (error instanceof Error) {
    message = error.message;
  }

  console.error(removeTerminalControls(message));
  process.exitCode = 1;
}
