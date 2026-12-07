import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { installSkill, listSkillFolders, removeSkill } from "./skill.ts";

const bridgeSkill = "---\nname: ai-browser-bridge\ndescription: Ask.\n---\n";

let testFolder: string;
let packagedSkillPath: string;

beforeEach(async () => {
  testFolder = await mkdtemp(join(tmpdir(), "bridge-skill-"));
  packagedSkillPath = join(testFolder, "SKILL.md");
  await writeFile(packagedSkillPath, bridgeSkill);
});

afterEach(async () => {
  await rm(testFolder, { recursive: true, force: true });
});

describe("listSkillFolders", () => {
  test("uses the home folder for each named agent", () => {
    expect(
      listSkillFolders({ claude: true, grok: true }, "/home/u", "/repo"),
    ).toEqual(["/home/u/.claude/skills", "/home/u/.grok/skills"]);
  });

  test("uses the repo root with --project", () => {
    expect(
      listSkillFolders({ codex: true, project: true }, "/home/u", "/repo"),
    ).toEqual(["/repo/.agents/skills"]);
  });

  test("uses --path as the skills folder", () => {
    expect(listSkillFolders({ path: "/skills" }, "/home/u", "/repo")).toEqual([
      "/skills",
    ]);
  });

  test("refuses to guess the agent", () => {
    expect(() => listSkillFolders({}, "/home/u", "/repo")).toThrow(
      "Pick the agent: --claude, --codex, or --grok.",
    );
    expect(() =>
      listSkillFolders({ path: "/skills", project: true }, "/home/u", "/repo"),
    ).toThrow("Pass --path or --project, not both.");
    expect(() =>
      listSkillFolders({ path: "/skills", claude: true }, "/home/u", "/repo"),
    ).toThrow("--path already names the skills folder.");
  });
});

describe("installSkill and removeSkill", () => {
  test("copies the skill, then removes it with its folder", async () => {
    const skillFolder = join(testFolder, ".claude", "skills");
    const skillPath = await installSkill(skillFolder, packagedSkillPath);

    expect(skillPath).toBe(join(skillFolder, "ai-browser-bridge", "SKILL.md"));
    expect(await readFile(skillPath, "utf8")).toBe(bridgeSkill);
    expect(await removeSkill(skillFolder)).toBe("removed");
    expect(await removeSkill(skillFolder)).toBe("missing");
  });

  test("keeps the folder when it holds other files", async () => {
    const skillFolder = join(testFolder, "skills");
    await installSkill(skillFolder, packagedSkillPath);
    await writeFile(join(skillFolder, "ai-browser-bridge", "notes.md"), "kept");

    expect(await removeSkill(skillFolder)).toBe("folder-kept");
  });

  test("refuses a linked skill folder", async () => {
    const skillFolder = join(testFolder, "skills");
    const linkedFolder = join(testFolder, "linked");
    await mkdir(skillFolder, { recursive: true });
    await mkdir(linkedFolder);
    await symlink(linkedFolder, join(skillFolder, "ai-browser-bridge"));

    await expect(installSkill(skillFolder, packagedSkillPath)).rejects.toThrow(
      "is a link.",
    );
    await expect(removeSkill(skillFolder)).rejects.toThrow("is a link.");
  });

  test("leaves another skill with the same folder name alone", async () => {
    const skillFolder = join(testFolder, "skills");
    const skillDirectory = join(skillFolder, "ai-browser-bridge");
    await mkdir(skillDirectory, { recursive: true });
    await writeFile(
      join(skillDirectory, "SKILL.md"),
      "---\nname: other\n---\n",
    );

    await expect(removeSkill(skillFolder)).rejects.toThrow(
      "is not the bridge skill.",
    );
  });
});
