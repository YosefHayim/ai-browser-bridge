// Starts the bridge command the terminal asked for.
// It parses the arguments, runs that command, and prints a short error if the command fails.

import { createInterface, type Interface } from "node:readline/promises";
import { startOutboundServe } from "@/mcp/local-agent.ts";
import { runAsk } from "./cli/commands/ask.ts";
import {
  runConnector,
  runDownload,
  runLivePage,
  runRewind,
  runTasks,
} from "./cli/commands/chat-desk-command.ts";
import { runConnect } from "./cli/commands/connect.ts";
import { runDesignCommand } from "./cli/commands/design-command.ts";
import { runDoctor } from "./cli/commands/doctor.ts";
import { runFanOut } from "./cli/commands/fan-out.ts";
import { runFlowCommand } from "./cli/commands/flow-command.ts";
import { runInspect } from "./cli/commands/inspect.ts";
import { runConversations } from "./cli/commands/list-conversations-command.ts";
import { pickPlanConversation, runPlan } from "./cli/commands/plan.ts";
import { runProjects } from "./cli/commands/projects.ts";
import { runStatus } from "./cli/commands/status.ts";
import { runThread } from "./cli/commands/thread.ts";
import {
  parseCli,
  pickInspectInvocation,
  pickPromptInvocation,
} from "./cli/parse-args.ts";

let readlineInterface: Interface | undefined;

await main().catch(reportFailure);
readlineInterface?.close();

async function main(): Promise<void> {
  // Node argv starts with the executable and script path.
  const invocation = parseCli(process.argv.slice(2));

  switch (invocation.command) {
    case "doctor":
      await runDoctor();
      return;
    case "status":
      await runStatus();
      return;
    case "ask":
      await runAsk(
        invocation.flags,
        pickPromptInvocation(invocation),
        getReadline(),
      );
      return;
    case "fan-out":
      await runFanOut(invocation.flags, invocation.positionals);
      return;
    case "conversations":
      await runConversations(invocation.flags, invocation.positionals);
      return;
    case "connect":
      await runConnect(invocation.flags, getReadline());
      return;
    case "serve":
      await startOutboundServe();
      return;
    case "inspect":
      if (invocation.positionals[0] == "page") {
        await runLivePage(invocation.flags, invocation.positionals.slice(1));
        return;
      }

      await runInspect(invocation.flags, pickInspectInvocation(invocation));
      return;
    case "plan":
      await runPlan(
        invocation.flags,
        pickPlanConversation(invocation.positionals),
      );
      return;
    case "thread":
      await runThread(invocation.flags, invocation.positionals);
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

  if (error instanceof Error) message = error.message;

  console.error(message);
  process.exitCode = 1;
}
