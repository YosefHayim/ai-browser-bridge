import { createInterface, type Interface } from "node:readline/promises";
import { startOutboundServe } from "@/mcp/serve.ts";
import { runAsk } from "./cli/commands/ask.ts";
import { runConnect } from "./cli/commands/connect.ts";
import { runConversations } from "./cli/commands/conversations.ts";
import { runDoctor } from "./cli/commands/doctor.ts";
import { runStatus } from "./cli/commands/status.ts";
import { parseCli, readPromptInvocation, readQueryInvocation } from "./cli/parse-args.ts";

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
      await runAsk(invocation.flags, readPromptInvocation(invocation), getReadline());
      return;
    case "conversations":
      await runConversations(invocation.flags, readQueryInvocation(invocation));
      return;
    case "connect":
      await runConnect(invocation.flags, getReadline());
      return;
    case "serve":
      await startOutboundServe();
      return;
  }
}

function getReadline(): Interface {
  readlineInterface ??= createInterface({ input: process.stdin, output: process.stderr });
  return readlineInterface;
}

function reportFailure(error: unknown): void {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
