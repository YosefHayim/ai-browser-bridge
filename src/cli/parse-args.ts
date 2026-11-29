import { parseArgs } from "node:util";

export type CliCommandName = "doctor" | "status" | "ask" | "conversations" | "connect" | "serve";

export interface CliOptionValues {
  repo?: string;
  port?: string;
  provider?: string;
  debugPort?: string;
  cdpUrl?: string;
  asJson: boolean;
  fuzzy?: string;
  conversation?: string;
  timeout?: string;
  prompt?: string;
}

export interface ParsedCliInvocation {
  command: CliCommandName;
  flags: CliOptionValues;
  positionals: string[];
}

const commandNames: CliCommandName[] = [
  "doctor",
  "status",
  "ask",
  "conversations",
  "connect",
  "serve",
];

export function parseCli(argv: string[]): ParsedCliInvocation {
  const parsed = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      repo: { type: "string", short: "r" },
      port: { type: "string", short: "P" },
      provider: { type: "string", short: "p" },
      "debug-port": { type: "string" },
      "cdp-url": { type: "string" },
      json: { type: "boolean" },
      fuzzy: { type: "string", short: "f" },
      conversation: { type: "string", short: "c" },
      timeout: { type: "string", short: "t" },
      prompt: { type: "string" },
    },
  });

  // Index 0 is the command; the rest belong to that command.
  const command = parsed.positionals[0];
  const isCommandMissing = command == null;
  if (isCommandMissing) throw createUsageFailure();

  const isKnownCommand = commandNames.includes(command as CliCommandName);
  if (isKnownCommand == false) throw createUsageFailure();

  return {
    command: command as CliCommandName,
    flags: readFlags(parsed.values),

    // Drop the command so each command receives only its own arguments.
    positionals: parsed.positionals.slice(1),
  };
}

export function readPromptInvocation(invocation: ParsedCliInvocation): string | undefined {
  const promptFromArguments = invocation.positionals.join(" ").trim();
  const isPromptProvided = promptFromArguments.length > 0;
  if (isPromptProvided) return promptFromArguments;

  return invocation.flags.prompt;
}

export function readQueryInvocation(invocation: ParsedCliInvocation): string | undefined {
  const queryFromArguments = invocation.positionals.join(" ").trim();
  const isQueryProvided = queryFromArguments.length > 0;
  if (isQueryProvided) return queryFromArguments;

  return invocation.flags.fuzzy;
}

function readFlags(parsedValues: {
  repo?: string;
  port?: string;
  provider?: string;
  "debug-port"?: string;
  "cdp-url"?: string;
  json?: boolean;
  fuzzy?: string;
  conversation?: string;
  timeout?: string;
  prompt?: string;
}): CliOptionValues {
  return {
    repo: parsedValues.repo,
    port: parsedValues.port,
    provider: parsedValues.provider,
    debugPort: parsedValues["debug-port"],
    cdpUrl: parsedValues["cdp-url"],
    asJson: parsedValues.json ?? false,
    fuzzy: parsedValues.fuzzy,
    conversation: parsedValues.conversation,
    timeout: parsedValues.timeout,
    prompt: parsedValues.prompt,
  };
}

function createUsageFailure(): Error {
  return new Error(`Unknown or missing command. Expected one of: ${commandNames.join(", ")}`);
}
