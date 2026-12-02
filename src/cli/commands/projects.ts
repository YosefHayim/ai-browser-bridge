// Lists ChatGPT projects and files loose chats into a project named in the title.
// Nothing is deleted. A dry run prints the matches and moves nothing.

import { callThroughChromeHold } from "@/browser/chrome-hold.ts";
import {
  type ChatFiling,
  type ChatProject,
  defaultChatScrolls,
  type FileSkip,
  formatProjectReport,
  type ProjectAction,
  type ProjectReport,
} from "@/providers/chatgpt/project-list.ts";
import { requireChatGptCommand } from "@/providers/open-site.ts";
import { readSettings } from "@/settings.ts";
import { readHoldAddress } from "../fresh-hold.ts";
import type { CliOptionValues } from "../parse-args.ts";

export async function runProjects(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  requireChatGptCommand("Projects", flags.provider);

  const scrolls = readScrollCount(flags.scrolls);
  const action = readProjectCommand(positionals, flags.dryRun == true, scrolls);
  const settings = await readSettings(flags);
  const holdAnswer = await callThroughChromeHold({
    kind: "projects",
    address: readHoldAddress(settings),
    action,
  });

  const projectReport = readProjectReport(holdAnswer.heldMessage);

  if (flags.asJson) {
    console.log(JSON.stringify(projectReport, null, 2));
    return;
  }

  process.stdout.write(formatProjectReport(projectReport));
}

export function readScrollCount(scrollFlag: string | undefined): number {
  const isScrollFlagBlank = scrollFlag == null || scrollFlag.length == 0;

  if (isScrollFlagBlank) return defaultChatScrolls;

  const scrolls = Number(scrollFlag);
  const isWholeNumber = Number.isInteger(scrolls) && scrolls > 0;

  if (isWholeNumber == false) {
    throw new Error("Pass the number of scrolls as a whole number.");
  }

  return scrolls;
}

export function readProjectCommand(
  positionals: readonly string[],
  dryRun: boolean,
  scrolls = defaultChatScrolls,
): ProjectAction {
  const verb = positionals[0];

  if (verb == null || verb == "list") {
    if (positionals.length > 1) {
      throw new Error("Use list, create, rename, or file.");
    }

    return { name: "list", dryRun: false };
  }

  if (verb == "create") {
    const project = positionals.slice(1).join(" ").trim();

    if (project.length == 0) throw new Error("Pass the project name.");

    return { name: "create", project, dryRun: false };
  }

  if (verb == "rename") {
    if (positionals.length != 3) {
      throw new Error("Pass the project name and the new name.");
    }

    const project = positionals[1]?.trim() ?? "";
    const nextName = positionals[2]?.trim() ?? "";

    if (project.length == 0 || nextName.length == 0) {
      throw new Error("Pass the project name and the new name.");
    }

    return { name: "rename", project, nextName, dryRun: false };
  }

  if (verb == "file") {
    const title = positionals.slice(1).join(" ").trim();
    const action: ProjectAction = { name: "file", dryRun, scrolls };

    if (title.length > 0) action.title = title;

    return action;
  }

  throw new Error("Use list, create, rename, or file.");
}

function readProjectReport(heldReport: unknown): ProjectReport {
  if (typeof heldReport != "object" || heldReport == null) {
    throw new Error("Chrome hold returned an unexpected project report.");
  }

  const projects = Reflect.get(heldReport, "projects");
  const filedChats = Reflect.get(heldReport, "matches");
  const skipped = Reflect.get(heldReport, "skipped");
  const moved = Reflect.get(heldReport, "moved");
  const unexpected =
    Array.isArray(projects) == false ||
    Array.isArray(filedChats) == false ||
    Array.isArray(skipped) == false ||
    Array.isArray(moved) == false;

  if (unexpected) {
    throw new Error("Chrome hold returned an unexpected project report.");
  }

  const projectReport: ProjectReport = {
    projects: projects.map(readProject),
    matches: filedChats.map(readChatFiling),
    skipped: skipped.map(readSkip),
    moved: moved.map(readChatFiling),
  };
  const notice = Reflect.get(heldReport, "notice");

  if (typeof notice == "string") projectReport.notice = notice;

  return projectReport;
}

function readProject(heldProject: unknown): ChatProject {
  const id = readField(heldProject, "id");
  const projectName = readField(heldProject, "name");

  return { id, name: projectName };
}

function readChatFiling(heldFiling: unknown): ChatFiling {
  return {
    chatId: readField(heldFiling, "chatId"),
    title: readField(heldFiling, "title"),
    projectId: readField(heldFiling, "projectId"),
    projectName: readField(heldFiling, "projectName"),
  };
}

function readSkip(heldSkip: unknown): FileSkip {
  return {
    chatId: readField(heldSkip, "chatId"),
    title: readField(heldSkip, "title"),
    reason: readField(heldSkip, "reason"),
  };
}

function readField(heldObject: unknown, key: string): string {
  if (typeof heldObject != "object" || heldObject == null) {
    throw new Error("Chrome hold returned an unexpected project report.");
  }

  const field = Reflect.get(heldObject, key);

  if (typeof field != "string") {
    throw new Error("Chrome hold returned an unexpected project report.");
  }

  return field;
}
