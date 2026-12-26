// Names the options each command uses, so an option that would do nothing is
// refused instead of ignored.

import type { CliCommandName } from "./parse-args.ts";

const sharedOptions = [
  "repo",
  "debug-port",
  "cdp-url",
  "json",
  "show",
  "allow-secret-file",
];

const commandOptions: Record<CliCommandName, readonly string[]> = {
  help: ["help"],
  doctor: [],
  status: ["provider"],
  ask: [
    "provider",
    "conversation",
    "new",
    "timeout",
    "prompt",
    "model",
    "reasoning",
    "mode",
    "file",
    "stop",
    "search",
    "image",
    "research",
    "out",
    "detach",
    "dot",
    "on-done",
    "webhook",
    "webhook-answer",
  ],
  "ask-many": ["detach", "out", "timeout"],
  "ask-series": [
    "provider",
    "conversation",
    "new",
    "timeout",
    "model",
    "reasoning",
    "image",
    "out",
  ],
  relay: [
    "from",
    "to",
    "turns",
    "from-model",
    "from-reasoning",
    "to-model",
    "to-reasoning",
    "prompt",
    "timeout",
    "out",
  ],
  conversations: ["provider", "fuzzy"],
  thread: ["provider", "last", "markdown", "out"],
  retry: ["provider", "timeout"],
  wait: ["provider", "timeout", "out", "on-done", "webhook", "webhook-answer"],
  // The options after "webhook-answer" get their own refusal from bridge dot.
  dot: [
    "provider",
    "prompt",
    "timeout",
    "out",
    "on-done",
    "webhook",
    "webhook-answer",
    "conversation",
    "new",
    "model",
    "reasoning",
    "mode",
    "stop",
    "file",
    "search",
    "image",
    "research",
  ],
  projects: ["provider", "dry-run", "scrolls"],
  tasks: ["provider"],
  download: ["provider", "conversation"],
  rewind: ["provider"],
  connector: ["provider"],
  flow: ["provider", "file", "out"],
  design: [
    "provider",
    "prompt",
    "effort",
    "template",
    "file",
    "conversation",
    "timeout",
  ],
  skill: ["claude", "codex", "grok", "project", "path"],
  chrome: [],
  cache: ["confirm"],
};

export function refuseUnusedOptions(
  command: CliCommandName,
  givenOptions: readonly string[],
): void {
  const usedOptions = [...sharedOptions, ...commandOptions[command]];
  const unusedOptions = givenOptions.filter(function isUnused(option) {
    return usedOptions.includes(option) == false;
  });

  if (unusedOptions.length == 0) {
    return;
  }

  const unusedFlags = unusedOptions.map(function writeAsFlag(option) {
    return `--${option}`;
  });

  throw new Error(
    `bridge ${command} does not take ${unusedFlags.join(", ")}. Nothing was done. Run bridge ${command} --help.`,
  );
}
