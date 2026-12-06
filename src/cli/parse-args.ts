// Reads the bridge command and its flags from the terminal.
// The first word chooses the command, and later words are that command's own text.

import { parseArgs } from "node:util";

export type CliCommandName =
  | "doctor"
  | "status"
  | "ask"
  | "fan-out"
  | "conversations"
  | "connect"
  | "serve"
  | "inspect"
  | "plan"
  | "thread"
  | "projects"
  | "tasks"
  | "download"
  | "rewind"
  | "connector"
  | "flow"
  | "design";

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
  startNew: boolean;
  from?: string;
  follow: boolean;
  model?: string;
  reasoning?: string;
  file?: string[];
  stop?: boolean;
  mode?: string;
  search?: boolean;
  image?: boolean;
  research?: boolean;
  dryRun?: boolean;
  scrolls?: string;
  effort?: string;
  template?: string;
  out?: string;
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
  "fan-out",
  "conversations",
  "connect",
  "serve",
  "inspect",
  "plan",
  "thread",
  "projects",
  "tasks",
  "download",
  "rewind",
  "connector",
  "flow",
  "design",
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
      new: { type: "boolean" },
      from: { type: "string" },
      follow: { type: "boolean" },
      model: { type: "string" },
      reasoning: { type: "string" },
      file: { type: "string", multiple: true },
      stop: { type: "boolean" },
      mode: { type: "string" },
      search: { type: "boolean" },
      image: { type: "boolean" },
      research: { type: "boolean" },
      "dry-run": { type: "boolean" },
      scrolls: { type: "string" },
      effort: { type: "string" },
      template: { type: "string" },
      out: { type: "string" },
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
    flags: pickFlags(parsed.values),

    // Drop the command so each command receives only its own arguments.
    positionals: parsed.positionals.slice(1),
  };
}

export function pickPromptInvocation(
  invocation: ParsedCliInvocation,
): string | undefined {
  const promptFromArguments = invocation.positionals.join(" ").trim();
  const isPromptProvided = promptFromArguments.length > 0;

  if (isPromptProvided) return promptFromArguments;

  return invocation.flags.prompt;
}

export function pickQueryInvocation(
  invocation: ParsedCliInvocation,
): string | undefined {
  const queryFromArguments = invocation.positionals.join(" ").trim();
  const isQueryProvided = queryFromArguments.length > 0;

  if (isQueryProvided) return queryFromArguments;

  return invocation.flags.fuzzy;
}

export function pickInspectInvocation(
  invocation: ParsedCliInvocation,
): string | undefined {
  if (invocation.positionals.length > 1)
    throw new Error("Pass the local model with --from.");

  const conversationId = invocation.positionals[0];

  if (conversationId == null || conversationId.length == 0) return undefined;

  return conversationId;
}

function pickFlags(parsedValues: {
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
  new?: boolean;
  from?: string;
  follow?: boolean;
  model?: string;
  reasoning?: string;
  file?: string[];
  stop?: boolean;
  mode?: string;
  search?: boolean;
  image?: boolean;
  research?: boolean;
  "dry-run"?: boolean;
  scrolls?: string;
  effort?: string;
  template?: string;
  out?: string;
}): CliOptionValues {
  const flags: CliOptionValues = {
    asJson: parsedValues.json ?? false,
    startNew: parsedValues.new ?? false,
    follow: parsedValues.follow ?? false,
    search: parsedValues.search ?? false,
    image: parsedValues.image ?? false,
    research: parsedValues.research ?? false,
    dryRun: parsedValues["dry-run"] ?? false,
    stop: parsedValues.stop ?? false,
  };
  setTextFlag(flags, "repo", parsedValues.repo);
  setTextFlag(flags, "port", parsedValues.port);
  setTextFlag(flags, "provider", parsedValues.provider);
  setTextFlag(flags, "debugPort", parsedValues["debug-port"]);
  setTextFlag(flags, "cdpUrl", parsedValues["cdp-url"]);
  setTextFlag(flags, "fuzzy", parsedValues.fuzzy);
  setTextFlag(flags, "conversation", parsedValues.conversation);
  setTextFlag(flags, "timeout", parsedValues.timeout);
  setTextFlag(flags, "prompt", parsedValues.prompt);
  setTextFlag(flags, "from", parsedValues.from);
  setTextFlag(flags, "model", parsedValues.model);
  setTextFlag(flags, "reasoning", parsedValues.reasoning);
  setTextFlag(flags, "mode", parsedValues.mode);
  setFileFlag(flags, parsedValues.file);
  setTextFlag(flags, "scrolls", parsedValues.scrolls);
  setTextFlag(flags, "effort", parsedValues.effort);
  setTextFlag(flags, "template", parsedValues.template);
  setTextFlag(flags, "out", parsedValues.out);

  return flags;
}

type TextFlagName =
  | "repo"
  | "port"
  | "provider"
  | "debugPort"
  | "cdpUrl"
  | "fuzzy"
  | "conversation"
  | "timeout"
  | "prompt"
  | "from"
  | "model"
  | "reasoning"
  | "mode"
  | "scrolls"
  | "effort"
  | "template"
  | "out";

function setFileFlag(
  flags: CliOptionValues,
  parsedFile: string[] | undefined,
): void {
  if (parsedFile == null) return;

  const filePaths: string[] = [];

  for (const filePath of parsedFile) {
    if (filePath.length == 0) continue;

    filePaths.push(filePath);
  }

  if (filePaths.length == 0) return;

  flags.file = filePaths;
}

function setTextFlag(
  flags: CliOptionValues,
  name: TextFlagName,
  value: string | undefined,
): void {
  if (value == null) return;

  flags[name] = value;
}

function createUsageFailure(): Error {
  return new Error(
    `Unknown or missing command. Expected one of: ${commandNames.join(", ")}`,
  );
}
