// Reads the bridge command and its flags from the terminal.
// The first word chooses the command, and later words are that command's own text.

import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { refuseUnusedOptions } from "./command-options.ts";

export type CliCommandName =
  | "doctor"
  | "status"
  | "ask"
  | "ask-many"
  | "ask-series"
  | "relay"
  | "conversations"
  | "thread"
  | "retry"
  | "wait"
  | "dot"
  | "projects"
  | "tasks"
  | "download"
  | "rewind"
  | "connector"
  | "flow"
  | "design"
  | "skill"
  | "chrome"
  | "cache"
  | "help";

export interface CliOptionValues {
  repo?: string;
  provider?: string;
  debugPort?: string;
  cdpUrl?: string;
  asJson: boolean;
  fuzzy?: string;
  conversation?: string;
  timeout?: string;
  prompt?: string;
  startNew: boolean;
  model?: string;
  reasoning?: string;
  file?: string[];
  stop?: boolean;
  last?: boolean;
  markdown?: boolean;
  mode?: string;
  search?: boolean;
  image?: boolean;
  research?: boolean;
  dryRun?: boolean;
  scrolls?: string;
  effort?: string;
  template?: string;
  out?: string;
  claude?: boolean;
  codex?: boolean;
  grok?: boolean;
  project?: boolean;
  path?: string;
  confirm?: boolean;
  allowSecretFile?: boolean;
  detach?: boolean;
  dot?: boolean;
  show?: boolean;
  onDone?: string;
  webhook?: string;
  webhookAnswer?: boolean;
  from?: string;
  to?: string;
  turns?: string;
  fromModel?: string;
  fromReasoning?: string;
  toModel?: string;
  toReasoning?: string;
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
  "ask-many",
  "ask-series",
  "relay",
  "conversations",
  "thread",
  "retry",
  "wait",
  "dot",
  "projects",
  "tasks",
  "download",
  "rewind",
  "connector",
  "flow",
  "design",
  "skill",
  "chrome",
  "cache",
  "help",
];

export function parseCli(argv: string[]): ParsedCliInvocation {
  const parsed = parseBridgeArgs(argv);
  const flags = pickFlags(parsed.values);

  // Index 0 is the command; the rest belong to that command.
  const command = parsed.positionals[0];
  const isCommandMissing = command == null;

  if (isCommandMissing) {
    return { command: "help", flags, positionals: [] };
  }

  const isKnownCommand = commandNames.includes(command as CliCommandName);

  if (isKnownCommand == false) {
    throw createUsageFailure();
  }

  // Drop the command so each command receives only its own arguments.
  const commandWords = parsed.positionals.slice(1);
  const isHelpAsked = parsed.values.help == true && command != "help";

  if (isHelpAsked) {
    return { command: "help", flags, positionals: [command] };
  }

  const canPreview = command == "projects" && commandWords[0] == "file";

  if (flags.dryRun == true && canPreview == false) {
    throw new Error(
      "--dry-run only works with bridge projects file. Nothing was changed.",
    );
  }

  refuseUnusedOptions(command as CliCommandName, Object.keys(parsed.values));

  return {
    command: command as CliCommandName,
    flags,
    positionals: commandWords,
  };
}

export function pickHelpTopic(
  positionals: readonly string[],
): CliCommandName | null {
  const topic = positionals[0];

  if (topic == null) {
    return null;
  }

  const isKnownTopic = commandNames.includes(topic as CliCommandName);

  if (isKnownTopic == false) {
    throw createUsageFailure();
  }

  return topic as CliCommandName;
}

// Adds the help hint to the error parseArgs throws for an unknown or misused flag.
function parseBridgeArgs(argv: string[]) {
  try {
    return parseBridgeFlags(argv);
  } catch (error: unknown) {
    let message = String(error);

    if (error instanceof Error) {
      message = error.message;
    }

    throw new Error(`${message} Run bridge --help.`);
  }
}

function parseBridgeFlags(argv: string[]) {
  return parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      repo: { type: "string", short: "r" },
      provider: { type: "string", short: "p" },
      "debug-port": { type: "string" },
      "cdp-url": { type: "string" },
      json: { type: "boolean" },
      fuzzy: { type: "string", short: "f" },
      conversation: { type: "string", short: "c" },
      timeout: { type: "string", short: "t" },
      prompt: { type: "string" },
      new: { type: "boolean" },
      model: { type: "string" },
      reasoning: { type: "string" },
      file: { type: "string", multiple: true },
      stop: { type: "boolean" },
      last: { type: "boolean" },
      markdown: { type: "boolean" },
      mode: { type: "string" },
      search: { type: "boolean" },
      image: { type: "boolean" },
      research: { type: "boolean" },
      "dry-run": { type: "boolean" },
      scrolls: { type: "string" },
      effort: { type: "string" },
      template: { type: "string" },
      out: { type: "string" },
      claude: { type: "boolean" },
      codex: { type: "boolean" },
      grok: { type: "boolean" },
      project: { type: "boolean" },
      path: { type: "string" },
      confirm: { type: "boolean" },
      "allow-secret-file": { type: "boolean" },
      detach: { type: "boolean" },
      dot: { type: "boolean" },
      show: { type: "boolean" },
      "on-done": { type: "string" },
      webhook: { type: "string" },
      "webhook-answer": { type: "boolean" },
      from: { type: "string" },
      to: { type: "string" },
      turns: { type: "string" },
      "from-model": { type: "string" },
      "from-reasoning": { type: "string" },
      "to-model": { type: "string" },
      "to-reasoning": { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
}

export function pickPromptInvocation(
  invocation: ParsedCliInvocation,
): string | undefined {
  const promptFromArguments = invocation.positionals.join(" ").trim();
  const isPromptProvided = promptFromArguments.length > 0;

  if (isPromptProvided) {
    return promptFromArguments;
  }

  return invocation.flags.prompt;
}

function pickFlags(parsedValues: {
  repo?: string;
  provider?: string;
  "debug-port"?: string;
  "cdp-url"?: string;
  json?: boolean;
  fuzzy?: string;
  conversation?: string;
  timeout?: string;
  prompt?: string;
  new?: boolean;
  model?: string;
  reasoning?: string;
  file?: string[];
  stop?: boolean;
  last?: boolean;
  markdown?: boolean;
  mode?: string;
  search?: boolean;
  image?: boolean;
  research?: boolean;
  "dry-run"?: boolean;
  scrolls?: string;
  effort?: string;
  template?: string;
  out?: string;
  claude?: boolean;
  codex?: boolean;
  grok?: boolean;
  project?: boolean;
  path?: string;
  confirm?: boolean;
  "allow-secret-file"?: boolean;
  detach?: boolean;
  dot?: boolean;
  show?: boolean;
  "on-done"?: string;
  webhook?: string;
  "webhook-answer"?: boolean;
  from?: string;
  to?: string;
  turns?: string;
  "from-model"?: string;
  "from-reasoning"?: string;
  "to-model"?: string;
  "to-reasoning"?: string;
}): CliOptionValues {
  const flags: CliOptionValues = {
    asJson: parsedValues.json ?? false,
    startNew: parsedValues.new ?? false,
    search: parsedValues.search ?? false,
    image: parsedValues.image ?? false,
    research: parsedValues.research ?? false,
    dryRun: parsedValues["dry-run"] ?? false,
    stop: parsedValues.stop ?? false,
    last: parsedValues.last ?? false,
    markdown: parsedValues.markdown ?? false,
    claude: parsedValues.claude ?? false,
    codex: parsedValues.codex ?? false,
    grok: parsedValues.grok ?? false,
    project: parsedValues.project ?? false,
    confirm: parsedValues.confirm ?? false,
    allowSecretFile: parsedValues["allow-secret-file"] ?? false,
    detach: parsedValues.detach ?? false,
    dot: parsedValues.dot ?? false,
    show: parsedValues.show ?? false,
    webhookAnswer: parsedValues["webhook-answer"] ?? false,
  };
  setStringFlag(flags, "repo", parsedValues.repo);
  setStringFlag(flags, "provider", parsedValues.provider);
  setStringFlag(flags, "debugPort", parsedValues["debug-port"]);
  setStringFlag(flags, "cdpUrl", parsedValues["cdp-url"]);
  setStringFlag(flags, "fuzzy", parsedValues.fuzzy);
  setStringFlag(flags, "conversation", parsedValues.conversation);
  setStringFlag(flags, "timeout", parsedValues.timeout);
  setStringFlag(flags, "prompt", parsedValues.prompt);
  setStringFlag(flags, "model", parsedValues.model);
  setStringFlag(flags, "reasoning", parsedValues.reasoning);
  setStringFlag(flags, "mode", parsedValues.mode);
  setFileFlag(flags, parsedValues.file);
  setStringFlag(flags, "scrolls", parsedValues.scrolls);
  setStringFlag(flags, "effort", parsedValues.effort);
  setStringFlag(flags, "template", parsedValues.template);
  setStringFlag(flags, "out", parsedValues.out);
  setStringFlag(flags, "path", parsedValues.path);
  setStringFlag(flags, "onDone", parsedValues["on-done"]);
  setStringFlag(flags, "webhook", parsedValues.webhook);
  setStringFlag(flags, "from", parsedValues.from);
  setStringFlag(flags, "to", parsedValues.to);
  setStringFlag(flags, "turns", parsedValues.turns);
  setStringFlag(flags, "fromModel", parsedValues["from-model"]);
  setStringFlag(flags, "fromReasoning", parsedValues["from-reasoning"]);
  setStringFlag(flags, "toModel", parsedValues["to-model"]);
  setStringFlag(flags, "toReasoning", parsedValues["to-reasoning"]);

  return flags;
}

type StringFlagName =
  | "repo"
  | "provider"
  | "debugPort"
  | "cdpUrl"
  | "fuzzy"
  | "conversation"
  | "timeout"
  | "prompt"
  | "model"
  | "reasoning"
  | "mode"
  | "scrolls"
  | "effort"
  | "template"
  | "out"
  | "path"
  | "onDone"
  | "webhook"
  | "from"
  | "to"
  | "turns"
  | "fromModel"
  | "fromReasoning"
  | "toModel"
  | "toReasoning";

function setFileFlag(
  flags: CliOptionValues,
  parsedFile: string[] | undefined,
): void {
  if (parsedFile == null) {
    return;
  }

  const filePaths: string[] = [];

  for (const filePath of parsedFile) {
    if (filePath.length == 0) {
      continue;
    }

    // The file that is checked for secrets is then the file that is sent,
    // whatever folder the background process runs in.
    filePaths.push(resolve(filePath));
  }

  if (filePaths.length == 0) {
    return;
  }

  flags.file = filePaths;
}

function setStringFlag(
  flags: CliOptionValues,
  name: StringFlagName,
  flagSetting: string | undefined,
): void {
  if (flagSetting == null) {
    return;
  }

  flags[name] = flagSetting;
}

function createUsageFailure(): Error {
  return new Error(
    `Unknown command. Expected one of: ${commandNames.join(", ")}. Run bridge --help.`,
  );
}
