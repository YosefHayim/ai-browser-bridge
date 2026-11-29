import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { isMissingFile } from "@/is-missing-file.ts";
import type { ToolApprovalGate } from "./approvals.ts";
import { findSafePath } from "./sandbox.ts";

const execFileAsync = promisify(execFile);
const packageManagers = ["npm", "pnpm", "yarn", "pip", "cargo"] as const;

type PackageManager = (typeof packageManagers)[number];

export const toolDefinitions = {
  read_file: {
    title: "Read repository file",
    description:
      "Read a UTF-8 text file from the target repository. Paths are checked against the repo root and symlinks.",
    inputSchema: z.object({ path: z.string().describe("Repository-relative file path") }),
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
    inputSchema: z.object({
      query: z.string().describe("Ripgrep pattern"),
      path: z.string().optional().describe("Repository-relative path to search"),
    }),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  git_diff: {
    title: "Read repository diff",
    description: "Read the current uncommitted Git diff and diff stat for the target repository.",
    inputSchema: z.object({}),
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
    inputSchema: z.object({ patch: z.string().describe("Unified Git patch") }),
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
    inputSchema: z.object({
      manager: z.enum(packageManagers).describe("Package manager to run"),
      packages: z.array(z.string()).min(1).describe("Package names to install"),
      path: z.string().optional().describe("Repository-relative install directory"),
    }),
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
} as const;

export interface ToolRateLimiter {
  allows(toolName: string): boolean;
}

export interface RepoToolContext {
  repoRoot: string;
  approvals: ToolApprovalGate;
  rateLimiter?: ToolRateLimiter;
}

export function createToolRateLimiter(windowMs = 60_000, maxCalls = 60): ToolRateLimiter {
  const callsByTool = new Map<string, number[]>();

  return {
    allows(toolName: string): boolean {
      const now = Date.now();
      const cutoff = now - windowMs;
      const recentCalls = (callsByTool.get(toolName) ?? []).filter((calledAt) => calledAt > cutoff);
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
  const isRateLimited = toolContext.rateLimiter?.allows(toolName) == false;
  if (isRateLimited) {
    return createToolReply(`Tool ${toolName} is rate limited. Try again shortly.`, true);
  }

  try {
    switch (toolName) {
      case "read_file":
        return await readFileTool(toolArguments, toolContext);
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
    return createToolReply(readErrorMessage(error), true);
  }
}

export function createToolReply(message: string, isError = false): McpToolReply {
  const boundedMessage = boundToolMessage(message);
  return { content: [{ type: "text", text: boundedMessage }], isError };
}

function boundToolMessage(message: string): string {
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
  // ANSI CSI sequences can hide text or rewrite terminal output.
  const escapeCharacter = String.fromCharCode(27);
  const ansiPattern = new RegExp(`${escapeCharacter}\\[[0-?]*[ -/]*[@-~]`, "g");
  const withoutAnsi = message.replace(ansiPattern, "");
  const withoutControls = stripControlCharacters(withoutAnsi);

  // Redact common inline secret assignments before returning model-visible output.
  const withoutInlineSecrets = withoutControls.replace(
    /\b(token|secret|password|api[_-]?key)\b(\s*[:=]\s*)(["']?)([^\s"',;]+)/gi,
    redactInlineSecret,
  );

  // Redact well-known provider key prefixes wherever they appear.
  return withoutInlineSecrets.replace(/\b(?:sk|gh[pousr])[-_][A-Za-z0-9_-]{8,}\b/g, "[redacted]");
}

function stripControlCharacters(message: string): string {
  let cleanedMessage = "";
  for (const character of message) {
    // Index 0 is the first code point of this single-character string.
    const codePoint = character.codePointAt(0) ?? 0;
    const isControlCharacter = codePoint < 32 && character != "\t" && character != "\n";
    const isDeleteCharacter = codePoint == 127;
    const isUnsafe = isControlCharacter || isDeleteCharacter;
    if (isUnsafe) continue;

    cleanedMessage += character;
  }

  return cleanedMessage;
}

function redactInlineSecret(
  _match: string,
  label: string,
  separator: string,
  quote: string,
): string {
  return `${label}${separator}${quote}[redacted]`;
}

async function readFileTool(
  toolArguments: Record<string, unknown>,
  toolContext: RepoToolContext,
): Promise<McpToolReply> {
  const requestedPath = requireString(toolArguments.path, "path");
  const safePath = await findSafePath(toolContext.repoRoot, requestedPath);
  const fileContents = await readFile(safePath, "utf8");
  return createToolReply(fileContents);
}

async function grepCodeTool(
  toolArguments: Record<string, unknown>,
  toolContext: RepoToolContext,
): Promise<McpToolReply> {
  const query = requireString(toolArguments.query, "query");
  const searchPath = toolArguments.path == null ? "." : requireString(toolArguments.path, "path");
  const target = await findSafePath(toolContext.repoRoot, searchPath);

  const { stdout } = await execFileAsync(
    "rg",
    ["--line-number", "--hidden", "--glob", "!.git", "--glob", "!node_modules", query, target],
    { cwd: toolContext.repoRoot },
  );
  return createToolReply(stdout);
}

async function gitDiffTool(toolContext: RepoToolContext): Promise<McpToolReply> {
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
  const gitPatch = requireString(toolArguments.patch, "patch");

  // Show only the first 14 patch lines in the approval prompt.
  const patchPreview = gitPatch.split("\n").slice(0, 14).join("\n");
  const isAllowed = await toolContext.approvals.authorize({
    kind: "write",
    toolName: "apply_patch",
    preview: patchPreview,
  });
  if (isAllowed == false) return createToolReply("apply_patch denied", true);

  await backupPatchedFiles(toolContext.repoRoot, gitPatch);
  await runWithStdin("git", ["apply", "--check", "-"], toolContext.repoRoot, gitPatch);
  await runWithStdin("git", ["apply", "-"], toolContext.repoRoot, gitPatch);
  return createToolReply("Patch applied.");
}

async function installTool(
  toolArguments: Record<string, unknown>,
  toolContext: RepoToolContext,
): Promise<McpToolReply> {
  const manager = requireString(toolArguments.manager, "manager") as PackageManager;
  const isSupportedManager = packageManagers.includes(manager);
  if (isSupportedManager == false) throw new Error(`Unsupported manager: ${manager}`);

  const packageList = toolArguments.packages;
  const isPackageList = Array.isArray(packageList);
  if (isPackageList == false) throw new Error("packages must be an array");

  const packages = packageList.map(requirePackageName);
  const installDirectory =
    toolArguments.path == null
      ? toolContext.repoRoot
      : await findSafePath(toolContext.repoRoot, requireString(toolArguments.path, "path"));
  const verb = readInstallVerb(manager);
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

function readInstallVerb(manager: PackageManager): string {
  const isNpm = manager == "npm";
  if (isNpm) return "install";

  const isPip = manager == "pip";
  if (isPip) return "install";

  return "add";
}

function requireString(candidate: unknown, label: string): string {
  const isText = typeof candidate == "string";
  if (isText == false) throw new Error(`${label} must be a non-empty string`);

  const isEmpty = candidate.length == 0;
  if (isEmpty) throw new Error(`${label} must be a non-empty string`);

  return candidate;
}

function requirePackageName(candidate: unknown): string {
  const packageName = requireString(candidate, "package");

  // Allowlist package-name characters before passing them to execFile.
  const hasSafeCharacters = /^[@A-Za-z0-9._/~^<>=+:-]+$/.test(packageName);
  if (hasSafeCharacters == false) throw new Error(`Unsafe package name: ${packageName}`);

  const startsWithDash = packageName.startsWith("-");
  if (startsWithDash) throw new Error(`Unsafe package name: ${packageName}`);

  return packageName;
}

function readErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function runWithStdin(
  command: string,
  argumentList: string[],
  workingDirectory: string,
  gitPatch: string,
): Promise<void> {
  await new Promise<void>(finishPatch);

  function finishPatch(finish: () => void, reject: (error: Error) => void): void {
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
      reject(new Error(`${command} exited ${code ?? "unknown"}: ${errorOutput.trim()}`));
    }

    child.stdin.end(gitPatch);
  }
}

async function backupPatchedFiles(repoRoot: string, gitPatch: string): Promise<void> {
  const backupRoot = join(repoRoot, ".bridge", "backups", randomUUID());
  await mkdir(backupRoot, { recursive: true });

  for (const requestedPath of patchedPaths(gitPatch)) {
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

function patchedPaths(gitPatch: string): string[] {
  const paths = new Set<string>();

  for (const line of gitPatch.split("\n")) {
    // Unified diffs name the destination file on the `+++ b/<path>` line.
    const pathLine = /^\+\+\+ b\/(.+)$/.exec(line);
    if (pathLine == null) continue;

    // Capture group 1 is the patched file path.
    const requestedPath = pathLine[1].trim();
    const hasPath = requestedPath.length > 0;
    if (hasPath == false) continue;
    if (requestedPath == "/dev/null") continue;

    paths.add(requestedPath);
  }

  return [...paths];
}
