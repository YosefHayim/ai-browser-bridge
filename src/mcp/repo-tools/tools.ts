// Runs the repo tools ChatGPT can call.
// Read, search, and diff stay inside the repo, and patch or install wait for approval.

import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { isMissingFile } from "@/files/is-missing-file.ts";
import {
  isWhitespaceCharacter,
  isWordBoundary,
  isWordCharacter,
} from "@/parse/text-characters.ts";
import {
  pickArgumentFields,
  pickChoice,
  pickOptionalString,
  pickRequiredString,
  pickRequiredStrings,
} from "../check-arguments.ts";
import { describeToolInput } from "../tool-input.ts";
import type { ToolApprovalGate } from "./approvals.ts";
import { findSafePath } from "./sandbox.ts";

const execFileAsync = promisify(execFile);
const PACKAGE_MANAGERS = ["npm", "pnpm", "yarn", "pip", "cargo"] as const;

type PackageManager = (typeof PACKAGE_MANAGERS)[number];

export const toolDefinitions = {
  read_file: {
    title: "Read repository file",
    description:
      "Read a UTF-8 text file from the target repository. Paths are checked against the repo root and symlinks.",
    inputSchema: describeToolInput(
      {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Repository-relative file path",
          },
        },
        required: ["path"],
      },
      pickFileArguments,
    ),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  grep_code: {
    title: "Search repository code",
    description:
      "Search repository text with ripgrep. The query and optional path stay inside the target repository.",
    inputSchema: describeToolInput(
      {
        type: "object",
        properties: {
          query: { type: "string", description: "Ripgrep pattern" },
          path: {
            type: "string",
            description: "Repository-relative path to search",
          },
        },
        required: ["query"],
      },
      pickGrepArguments,
    ),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  git_diff: {
    title: "Read repository diff",
    description:
      "Read the current uncommitted Git diff and diff stat for the target repository.",
    inputSchema: describeToolInput(
      { type: "object", properties: {} },
      pickEmptyArguments,
    ),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  apply_patch: {
    title: "Apply repository patch",
    description:
      "Apply a Git patch to the target repository after explicit user approval. Patched files are backed up first.",
    inputSchema: describeToolInput(
      {
        type: "object",
        properties: {
          patch: { type: "string", description: "Unified Git patch" },
        },
        required: ["patch"],
      },
      pickPatchArguments,
    ),
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  install: {
    title: "Install packages",
    description:
      "Install packages into the target repository after explicit user approval. Supported managers are npm, pnpm, yarn, pip and cargo.",
    inputSchema: describeToolInput(
      {
        type: "object",
        properties: {
          manager: {
            type: "string",
            enum: [...PACKAGE_MANAGERS],
            description: "Package manager to run",
          },
          packages: {
            type: "array",
            items: { type: "string" },
            minItems: 1,
            description: "Package names to install",
          },
          path: {
            type: "string",
            description: "Repository-relative install directory",
          },
        },
        required: ["manager", "packages"],
      },
      pickInstallArguments,
    ),
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
};

function pickFileArguments(toolArguments: unknown): { path: string } {
  return {
    path: pickRequiredString(pickArgumentFields(toolArguments), "path"),
  };
}

function pickGrepArguments(toolArguments: unknown): {
  query: string;
  path?: string;
} {
  const argumentFields = pickArgumentFields(toolArguments);
  const grep: { query: string; path?: string } = {
    query: pickRequiredString(argumentFields, "query"),
  };
  const path = pickOptionalString(argumentFields, "path");
  if (path != null) grep.path = path;

  return grep;
}

function pickEmptyArguments(toolArguments: unknown): Record<string, never> {
  pickArgumentFields(toolArguments);
  return {};
}

function pickPatchArguments(toolArguments: unknown): { patch: string } {
  return {
    patch: pickRequiredString(pickArgumentFields(toolArguments), "patch"),
  };
}

function pickInstallArguments(toolArguments: unknown): {
  manager: PackageManager;
  packages: string[];
  path?: string;
} {
  const argumentFields = pickArgumentFields(toolArguments);
  const install: {
    manager: PackageManager;
    packages: string[];
    path?: string;
  } = {
    manager: pickChoice(argumentFields, "manager", PACKAGE_MANAGERS),
    packages: pickRequiredStrings(argumentFields, "packages"),
  };
  const path = pickOptionalString(argumentFields, "path");
  if (path != null) install.path = path;

  return install;
}

export interface ToolRateLimiter {
  canAcceptToolCall(toolName: string): boolean;
}

export interface RepoToolContext {
  repoRoot: string;
  approvals: ToolApprovalGate;
  rateLimiter?: ToolRateLimiter;
}

export function createToolRateLimiter(
  windowMs = 60_000,
  maxCalls = 60,
): ToolRateLimiter {
  const callsByTool = new Map<string, number[]>();

  return {
    canAcceptToolCall(toolName: string): boolean {
      const now = Date.now();
      const cutoff = now - windowMs;
      const recentCalls = (callsByTool.get(toolName) ?? []).filter(
        (calledAt) => calledAt > cutoff,
      );
      const isLimitReached = recentCalls.length >= maxCalls;
      if (isLimitReached) {
        callsByTool.set(toolName, recentCalls);
        return false;
      }

      recentCalls.push(now);
      callsByTool.set(toolName, recentCalls);
      return true;
    },
  };
}

export interface McpToolReply {
  [key: string]: unknown;
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
}

export async function runTool(
  toolName: string,
  toolArguments: Record<string, unknown>,
  toolContext: RepoToolContext,
): Promise<McpToolReply> {
  const isRateLimited =
    toolContext.rateLimiter?.canAcceptToolCall(toolName) == false;
  if (isRateLimited) {
    return createToolReply(
      `Tool ${toolName} is rate limited. Try again shortly.`,
      true,
    );
  }

  try {
    switch (toolName) {
      case "read_file":
        return await getFileTool(toolArguments, toolContext);
      case "grep_code":
        return await grepCodeTool(toolArguments, toolContext);
      case "git_diff":
        return await gitDiffTool(toolContext);
      case "apply_patch":
        return await applyPatchTool(toolArguments, toolContext);
      case "install":
        return await installTool(toolArguments, toolContext);
      default:
        return createToolReply(`Unknown Tool: ${toolName}`, true);
    }
  } catch (error) {
    return createToolReply(pickErrorMessage(error), true);
  }
}

export function createToolReply(
  message: string,
  isError = false,
): McpToolReply {
  const boundedMessage = limitToolMessage(message);
  return { content: [{ type: "text", text: boundedMessage }], isError };
}

function limitToolMessage(message: string): string {
  const sanitizedMessage = sanitizeToolMessage(message);
  const outputLimit = 20_000;
  const isWithinLimit = sanitizedMessage.length <= outputLimit;
  if (isWithinLimit) return sanitizedMessage;

  // Keep the beginning of long output, where file paths and first errors usually appear.
  const keptMessage = sanitizedMessage.slice(0, outputLimit);
  const trimNotice = `\n\n[trimmed: output exceeded ${outputLimit} chars]`;
  return `${keptMessage}${trimNotice}`;
}

function sanitizeToolMessage(message: string): string {
  const withoutAnsi = stripAnsiSequences(message);
  const withoutControls = stripControlCharacters(withoutAnsi);
  const withoutInlineSecrets = redactInlineSecrets(withoutControls);

  return redactProviderKeys(withoutInlineSecrets);
}

function stripControlCharacters(message: string): string {
  let cleanedMessage = "";
  for (const character of message) {
    // Index 0 is the first code point of this single-character string.
    const codePoint = character.codePointAt(0) ?? 0;
    const isControlCharacter =
      codePoint < 32 && character != "\t" && character != "\n";
    const isDeleteCharacter = codePoint == 127;
    const isUnsafe = isControlCharacter || isDeleteCharacter;

    if (isUnsafe) continue;

    cleanedMessage += character;
  }

  return cleanedMessage;
}

// Removes a finished terminal color code, such as the red "\u001b[31m" around a word.
// An unfinished code at the end of the text is left in place.
function stripAnsiSequences(message: string): string {
  var cleanedMessage = "";
  var index = 0;

  while (index < message.length) {
    const sequenceEnd = findAnsiSequenceEnd(message, index);

    if (sequenceEnd == index) {
      const character = message[index];

      if (character != null) cleanedMessage += character;

      index += 1;
      continue;
    }

    index = sequenceEnd;
  }

  return cleanedMessage;
}

// The index just after a complete color code that starts at index.
// "\u001b[31mhello" ends the code at h. "\u001b[31" has no complete code.
function findAnsiSequenceEnd(message: string, index: number): number {
  const opensSequence = message[index] == "\u001b" && message[index + 1] == "[";

  if (opensSequence == false) return index;

  var cursor = index + 2;
  var readingParameters = true;

  while (cursor < message.length) {
    const code = message.charCodeAt(cursor);
    const parameter = code >= 48 && code <= 63;
    const intermediate = code >= 32 && code <= 47;
    const finalByte = code >= 64 && code <= 126;

    if (readingParameters && parameter) {
      cursor += 1;
      continue;
    }

    readingParameters = false;

    if (intermediate) {
      cursor += 1;
      continue;
    }

    if (finalByte) return cursor + 1;

    return index;
  }

  return index;
}

// Hides the value written after a secret label.
// "token: abc123456" becomes "token: [redacted]".
function redactInlineSecrets(message: string): string {
  var cleanedMessage = "";
  var index = 0;

  while (index < message.length) {
    const label = findSecretLabel(message, index);

    if (label == null) {
      const character = message[index];

      if (character != null) cleanedMessage += character;

      index += 1;
      continue;
    }

    const separator = findSecretSeparator(message, index + label.length);

    if (separator == null) {
      const character = message[index];

      if (character != null) cleanedMessage += character;

      index += 1;
      continue;
    }

    const secretEnd = findSecretEnd(message, separator.secretStart);

    cleanedMessage += `${label}${separator.text}${separator.quote}[redacted]`;
    index = secretEnd;
  }

  return cleanedMessage;
}

// A whole word that names a secret: token, secret, password, api_key, api-key, or apikey.
// "mytoken" and "tokens" do not count, because the word does not start and end there.
function findSecretLabel(message: string, index: number): string | undefined {
  const names = ["token", "secret", "password", "api_key", "api-key", "apikey"];
  const rest = message.slice(index).toLowerCase();

  if (isWordBoundary(message, index) == false) return undefined;

  for (const name of names) {
    if (rest.startsWith(name) == false) continue;

    const end = index + name.length;

    if (isWordBoundary(message, end) == false) continue;

    return message.slice(index, end);
  }

  return undefined;
}

// The colon or equals sign, the spaces around it, and an opening quote.
// In `api_key: "xyz"`, the kept separator is `: ` and the quote is `"`.
function findSecretSeparator(
  message: string,
  index: number,
): { text: string; quote: string; secretStart: number } | undefined {
  var cursor = index;
  var quote = "";

  while (cursor < message.length) {
    const character = message[cursor];

    if (character == null || isWhitespaceCharacter(character) == false) break;

    cursor += 1;
  }

  const mark = message[cursor];

  if (mark != ":" && mark != "=") return undefined;

  cursor += 1;

  while (cursor < message.length) {
    const character = message[cursor];

    if (character == null || isWhitespaceCharacter(character) == false) break;

    cursor += 1;
  }

  const quoteCharacter = message[cursor];

  if (quoteCharacter == "'" || quoteCharacter == '"') {
    quote = quoteCharacter;
    cursor += 1;
  }

  const secretCharacter = message[cursor];

  if (secretCharacter == null) return undefined;
  if (isSecretCharacter(secretCharacter) == false) return undefined;

  return {
    text: message.slice(index, cursor - quote.length),
    quote,
    secretStart: cursor,
  };
}

// The value runs until a space, quote, comma, or semicolon.
// In "token: abc, next", the hidden value is "abc".
function findSecretEnd(message: string, index: number): number {
  let cursor = index;

  while (cursor < message.length) {
    const character = message[cursor];

    if (character == null || isSecretCharacter(character) == false) break;

    cursor += 1;
  }

  return cursor;
}

// A character that can still belong to the secret value.
// A space, quote, comma, or semicolon ends the value instead.
function isSecretCharacter(character: string): boolean {
  if (isWhitespaceCharacter(character)) return false;
  if (character == "'" || character == '"') return false;
  if (character == "," || character == ";") return false;

  return true;
}

// Hides a provider key such as "sk-livekey123456" or "ghp_abcdefgh".
// The surrounding sentence stays. The key becomes "[redacted]".
function redactProviderKeys(message: string): string {
  var cleanedMessage = "";
  var index = 0;

  while (index < message.length) {
    const keyEnd = findProviderKeyEnd(message, index);

    if (keyEnd == index) {
      const character = message[index];

      if (character != null) cleanedMessage += character;

      index += 1;
      continue;
    }

    cleanedMessage += "[redacted]";
    index = keyEnd;
  }

  return cleanedMessage;
}

// The end of a key: "sk" or "gh" plus p, o, u, s, or r, then - or _, then 8 or more key characters.
// A hyphen after the key stays visible, so "sk-livekey12-" hides only "sk-livekey12".
function findProviderKeyEnd(message: string, index: number): number {
  if (isWordBoundary(message, index) == false) return index;

  var cursor = index;
  const startsWithSk = message.startsWith("sk", index);
  const startsWithGh = message.startsWith("gh", index);

  if (startsWithSk) cursor += 2;

  if (startsWithSk == false && startsWithGh) {
    const third = message[index + 2];
    const githubKind =
      third == "p" ||
      third == "o" ||
      third == "u" ||
      third == "s" ||
      third == "r";

    if (githubKind == false) return index;

    cursor += 3;
  }

  if (startsWithSk == false && startsWithGh == false) return index;

  const separator = message[cursor];

  if (separator != "-" && separator != "_") return index;

  cursor += 1;

  var keyLength = 0;

  while (cursor < message.length) {
    const character = message[cursor];

    if (character == null || isKeyCharacter(character) == false) break;

    cursor += 1;
    keyLength += 1;
  }

  while (keyLength >= 8 && isWordBoundary(message, cursor) == false) {
    cursor -= 1;
    keyLength -= 1;
  }

  if (keyLength < 8) return index;
  if (isWordBoundary(message, cursor) == false) return index;

  return cursor;
}

// A letter, digit, underscore, or hyphen inside the body of a provider key.
function isKeyCharacter(character: string): boolean {
  if (isWordCharacter(character)) return true;

  return character == "-";
}

async function getFileTool(
  toolArguments: Record<string, unknown>,
  toolContext: RepoToolContext,
): Promise<McpToolReply> {
  const requestedPath = requireString(toolArguments["path"], "path");
  const safePath = await findSafePath(toolContext.repoRoot, requestedPath);
  const fileContents = await readFile(safePath, "utf8");

  return createToolReply(fileContents);
}

async function grepCodeTool(
  toolArguments: Record<string, unknown>,
  toolContext: RepoToolContext,
): Promise<McpToolReply> {
  const query = requireString(toolArguments["query"], "query");
  let searchPath = ".";

  if (toolArguments["path"] != null) {
    searchPath = requireString(toolArguments["path"], "path");
  }
  const target = await findSafePath(toolContext.repoRoot, searchPath);
  const { stdout } = await execFileAsync(
    "rg",
    [
      "--line-number",
      "--hidden",
      "--glob",
      "!.git",
      "--glob",
      "!node_modules",
      query,
      target,
    ],
    { cwd: toolContext.repoRoot },
  );

  return createToolReply(stdout);
}

async function gitDiffTool(
  toolContext: RepoToolContext,
): Promise<McpToolReply> {
  const statReply = await execFileAsync("git", ["diff", "HEAD", "--stat"], {
    cwd: toolContext.repoRoot,
  });
  const diffReply = await execFileAsync("git", ["diff", "HEAD"], {
    cwd: toolContext.repoRoot,
  });

  return createToolReply(`${statReply.stdout}\n${diffReply.stdout}`);
}

async function applyPatchTool(
  toolArguments: Record<string, unknown>,
  toolContext: RepoToolContext,
): Promise<McpToolReply> {
  const gitPatch = requireString(toolArguments["patch"], "patch");

  // Show only the first 14 patch lines in the approval prompt.
  const patchPreview = gitPatch.split("\n").slice(0, 14).join("\n");
  const isAllowed = await toolContext.approvals.authorize({
    kind: "patch",
    toolName: "apply_patch",
    preview: patchPreview,
  });

  if (isAllowed == false) return createToolReply("apply_patch denied", true);

  await backupPatchedFiles(toolContext.repoRoot, gitPatch);

  await runWithStdin(
    "git",
    ["apply", "--check", "-"],
    toolContext.repoRoot,
    gitPatch,
  );
  await runWithStdin("git", ["apply", "-"], toolContext.repoRoot, gitPatch);

  return createToolReply("Patch applied.");
}

async function installTool(
  toolArguments: Record<string, unknown>,
  toolContext: RepoToolContext,
): Promise<McpToolReply> {
  const manager = requireString(
    toolArguments["manager"],
    "manager",
  ) as PackageManager;
  const isSupportedManager = PACKAGE_MANAGERS.includes(manager);

  if (isSupportedManager == false) {
    throw new Error(`Unsupported manager: ${manager}`);
  }

  const packageList = toolArguments["packages"];
  const isPackageList = Array.isArray(packageList);

  if (isPackageList == false) throw new Error("packages must be an array");

  const packages = packageList.map(requirePackageName);
  let installDirectory = toolContext.repoRoot;

  if (toolArguments["path"] != null) {
    installDirectory = await findSafePath(
      toolContext.repoRoot,
      requireString(toolArguments["path"], "path"),
    );
  }
  const verb = pickInstallVerb(manager);
  const commandLine = `${manager} ${verb} ${packages.join(" ")}`;
  const isAllowed = await toolContext.approvals.authorize({
    kind: "install",
    toolName: "install",
    preview: commandLine,
  });

  if (isAllowed == false) return createToolReply("install denied", true);

  const { stdout, stderr } = await execFileAsync(manager, [verb, ...packages], {
    cwd: installDirectory,
  });

  return createToolReply(`${stdout}\n${stderr}`.trim());
}

function pickInstallVerb(manager: PackageManager): string {
  const isNpm = manager == "npm";

  if (isNpm) return "install";

  const isPip = manager == "pip";

  if (isPip) return "install";

  return "add";
}

function requireString(candidate: unknown, label: string): string {
  const isString = typeof candidate == "string";
  if (isString == false) throw new Error(`${label} must be a non-empty string`);

  const isEmpty = candidate.length == 0;
  if (isEmpty) throw new Error(`${label} must be a non-empty string`);

  return candidate;
}

// A package name may use letters, digits, and @ . _ / ~ ^ < > = + : -
// "-foo" and "foo bar" are rejected. "@scope/pkg" and "pkg>=1" are allowed.
function requirePackageName(candidate: unknown): string {
  const packageName = requireString(candidate, "package");

  if (packageName.startsWith("-")) {
    throw new Error(`Unsafe package name: ${packageName}`);
  }

  for (const character of packageName) {
    if (isPackageCharacter(character)) continue;

    throw new Error(`Unsafe package name: ${packageName}`);
  }

  return packageName;
}

// One character that is safe inside a package name.
// A space or an exclamation mark is not.
function isPackageCharacter(character: string): boolean {
  if (character >= "A" && character <= "Z") return true;
  if (character >= "a" && character <= "z") return true;
  if (character >= "0" && character <= "9") return true;

  const allowed = "@._/~^<>=+:-";

  return allowed.includes(character);
}

function pickErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;

  return String(error);
}

async function runWithStdin(
  command: string,
  argumentList: string[],
  workingDirectory: string,
  gitPatch: string,
): Promise<void> {
  await new Promise<void>(finishPatch);

  function finishPatch(
    finish: () => void,
    reject: (error: Error) => void,
  ): void {
    const child = spawn(command, argumentList, {
      cwd: workingDirectory,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let errorOutput = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", collectErrorOutput);
    child.on("error", reject);
    child.on("close", closePatch);

    function collectErrorOutput(chunk: string): void {
      errorOutput += chunk;
    }

    function closePatch(code: number | null): void {
      if (code == 0) {
        finish();
        return;
      }
      reject(
        new Error(
          `${command} exited ${code ?? "unknown"}: ${errorOutput.trim()}`,
        ),
      );
    }

    child.stdin.end(gitPatch);
  }
}

async function backupPatchedFiles(
  repoRoot: string,
  gitPatch: string,
): Promise<void> {
  const backupRoot = join(repoRoot, ".bridge", "backups", randomUUID());
  await mkdir(backupRoot, { recursive: true });

  for (const requestedPath of listPatchedPaths(gitPatch)) {
    const safePath = await findSafePath(repoRoot, requestedPath);

    try {
      const backupPath = join(backupRoot, requestedPath);
      await mkdir(dirname(backupPath), { recursive: true });
      await copyFile(safePath, backupPath);
    } catch (error) {
      const isMissing = isMissingFile(error);
      if (isMissing == false) throw error;
    }
  }
}

// The file paths from lines that start with "+++ b/".
// "+++ b/src/main.ts" gives "src/main.ts". An empty path and "/dev/null" are skipped.
function listPatchedPaths(gitPatch: string): string[] {
  const paths = new Set<string>();

  for (const line of gitPatch.split("\n")) {
    const prefix = "+++ b/";

    if (line.startsWith(prefix) == false) continue;

    const requestedPath = line.slice(prefix.length).trim();
    const hasPath = requestedPath.length > 0;

    if (hasPath == false) continue;
    if (requestedPath == "/dev/null") continue;

    paths.add(requestedPath);
  }

  return [...paths];
}
