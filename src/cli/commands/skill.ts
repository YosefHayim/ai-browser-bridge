// Installs or removes the bridge SKILL.md for the coding agents the user names.
// It copies the packaged file and never writes through a link the user made.

import { copyFile, lstat, mkdir, readFile, rm, rmdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import { findRepoRoot } from "@/cli/settings.ts";

const SKILL_NAME = "ai-browser-bridge";
const SKILL_FILE_NAME = "SKILL.md";

type SkillAgentName = "claude" | "codex" | "grok";

// Each agent's documented skills folder, under the home folder or the repo root.
const agentSkillFolders: Record<SkillAgentName, string> = {
  claude: join(".claude", "skills"),
  codex: join(".agents", "skills"),
  grok: join(".grok", "skills"),
};

export interface SkillPlacement {
  claude?: boolean;
  codex?: boolean;
  grok?: boolean;
  project?: boolean;
  path?: string;
}

export type SkillRemoval = "removed" | "missing" | "folder-kept";

export async function runSkill(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const [skillAction, ...extraWords] = positionals;
  const hasExtraWords = extraWords.length > 0;

  if (hasExtraWords) {
    throw new Error("Skill takes only install or remove.");
  }

  const isKnownAction = skillAction == "install" || skillAction == "remove";

  if (isKnownAction == false) {
    throw new Error("Use skill install or skill remove.");
  }

  const repoFolder = await findRepoRoot(flags.repo ?? process.cwd());
  const skillFolders = listSkillFolders(flags, homedir(), repoFolder);

  switch (skillAction) {
    case "install":
      for (const skillFolder of skillFolders) {
        const skillPath = await installSkill(
          skillFolder,
          getPackagedSkillPath(),
        );

        console.log(`Installed the skill at ${skillPath}`);
      }

      return;
    case "remove":
      for (const skillFolder of skillFolders) {
        const skillDirectory = join(skillFolder, SKILL_NAME);
        const removal = await removeSkill(skillFolder);

        console.log(describeSkillRemoval(removal, skillDirectory));
      }

      return;
  }
}

export function listSkillFolders(
  placement: SkillPlacement,
  homeFolder: string,
  repoFolder: string,
): string[] {
  const agentNames = readSkillAgents(placement);

  if (placement.path != null) {
    if (placement.project == true) {
      throw new Error("Pass --path or --project, not both.");
    }

    const hasAgentName = agentNames.length > 0;

    if (hasAgentName) {
      throw new Error(
        "--path already names the skills folder. Drop --claude, --codex, and --grok.",
      );
    }

    return [resolve(placement.path)];
  }

  const isAgentMissing = agentNames.length == 0;

  if (isAgentMissing) {
    throw new Error(
      "Pick the agent: --claude, --codex, or --grok. Or pass --path <skills folder>.",
    );
  }

  let baseFolder = homeFolder;

  if (placement.project == true) {
    baseFolder = repoFolder;
  }

  const skillFolders: string[] = [];

  for (const agentName of agentNames) {
    skillFolders.push(join(baseFolder, agentSkillFolders[agentName]));
  }

  return skillFolders;
}

export async function installSkill(
  skillFolder: string,
  packagedSkillPath: string,
): Promise<string> {
  const skillDirectory = join(skillFolder, SKILL_NAME);
  const skillPath = join(skillDirectory, SKILL_FILE_NAME);

  await refuseLink(skillDirectory);
  await refuseLink(skillPath);
  await mkdir(skillDirectory, { recursive: true });
  await copyFile(packagedSkillPath, skillPath);

  return skillPath;
}

export async function removeSkill(skillFolder: string): Promise<SkillRemoval> {
  const skillDirectory = join(skillFolder, SKILL_NAME);
  const skillPath = join(skillDirectory, SKILL_FILE_NAME);

  await refuseLink(skillDirectory);
  await refuseLink(skillPath);

  const installedSkill = await readFileWhenPresent(skillPath);

  if (installedSkill == null) {
    return "missing";
  }

  const isBridgeSkill = hasBridgeSkillName(installedSkill);

  if (isBridgeSkill == false) {
    throw new Error(`${skillPath} is not the bridge skill. It was left alone.`);
  }

  await rm(skillPath);

  try {
    await rmdir(skillDirectory);
  } catch (error: unknown) {
    const isFolderInUse = hasErrorCode(error, "ENOTEMPTY");

    if (isFolderInUse) {
      return "folder-kept";
    }

    throw error;
  }

  return "removed";
}

function readSkillAgents(placement: SkillPlacement): SkillAgentName[] {
  const agentNames: SkillAgentName[] = [];

  if (placement.claude == true) {
    agentNames.push("claude");
  }

  if (placement.codex == true) {
    agentNames.push("codex");
  }

  if (placement.grok == true) {
    agentNames.push("grok");
  }

  return agentNames;
}

// The source runs from src/cli/commands, and the npm build runs from dist.
function getPackagedSkillPath(): string {
  const isRunningFromTypeScript = import.meta.url.endsWith(".ts");

  if (isRunningFromTypeScript) {
    return fileURLToPath(new URL("../../../SKILL.md", import.meta.url));
  }

  return fileURLToPath(new URL("../SKILL.md", import.meta.url));
}

function describeSkillRemoval(
  removal: SkillRemoval,
  skillDirectory: string,
): string {
  switch (removal) {
    case "removed":
      return `Removed the skill from ${skillDirectory}`;
    case "missing":
      return `No bridge skill at ${skillDirectory}`;
    case "folder-kept":
      return `Removed SKILL.md. ${skillDirectory} has other files, so it was kept.`;
  }
}

async function refuseLink(path: string): Promise<void> {
  try {
    const fileStatus = await lstat(path);
    const isLink = fileStatus.isSymbolicLink();

    if (isLink) {
      throw new Error(
        `${path} is a link. Remove that link yourself, then run this again.`,
      );
    }
  } catch (error: unknown) {
    const isMissing = hasErrorCode(error, "ENOENT");

    if (isMissing) {
      return;
    }

    throw error;
  }
}

async function readFileWhenPresent(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error: unknown) {
    const isMissing = hasErrorCode(error, "ENOENT");

    if (isMissing) {
      return null;
    }

    throw error;
  }
}

function hasBridgeSkillName(skillMarkdown: string): boolean {
  const skillLines = skillMarkdown.split("\n");

  for (const skillLine of skillLines) {
    if (skillLine.trim() == `name: ${SKILL_NAME}`) {
      return true;
    }
  }

  return false;
}

function hasErrorCode(error: unknown, code: string): boolean {
  // The `in` check narrows the caught error so its code can be read.
  if (error instanceof Error && "code" in error) {
    return error.code == code;
  }

  return false;
}
