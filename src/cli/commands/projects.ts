// Lists ChatGPT projects and files loose chats into a project named in the title.
// Nothing is deleted. A dry run prints the matches and moves nothing.

import { callThroughChromeHold } from "@/browser/chrome-hold.ts";
import {
  type ChatProject,
  defaultChatScrolls,
  type FileMatch,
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
  const outcome = await callThroughChromeHold({
    kind: "projects",
    address: readHoldAddress(settings),
    action,
  });

  const report = readProjectReport(outcome.body);

  if (flags.asJson) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  process.stdout.write(formatProjectReport(report));
}

export function readScrollCount(text: string | undefined): number {
  if (text == null || text.length == 0) return defaultChatScrolls;

  const scrolls = Number(text);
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

function readProjectReport(value: unknown): ProjectReport {
  if (typeof value != "object" || value == null) {
    throw new Error("Chrome hold returned an unexpected project report.");
  }

  const projects = Reflect.get(value, "projects");
  const matches = Reflect.get(value, "matches");
  const skipped = Reflect.get(value, "skipped");
  const moved = Reflect.get(value, "moved");
  const unexpected =
    Array.isArray(projects) == false ||
    Array.isArray(matches) == false ||
    Array.isArray(skipped) == false ||
    Array.isArray(moved) == false;

  if (unexpected) {
    throw new Error("Chrome hold returned an unexpected project report.");
  }

  const report: ProjectReport = {
    projects: projects.map(readProject),
    matches: matches.map(readMatch),
    skipped: skipped.map(readSkip),
    moved: moved.map(readMatch),
  };
  const notice = Reflect.get(value, "notice");

  if (typeof notice == "string") report.notice = notice;

  return report;
}

function readProject(value: unknown): ChatProject {
  const id = readField(value, "id");
  const name = readField(value, "name");

  return { id, name };
}

function readMatch(value: unknown): FileMatch {
  return {
    chatId: readField(value, "chatId"),
    title: readField(value, "title"),
    projectId: readField(value, "projectId"),
    projectName: readField(value, "projectName"),
  };
}

function readSkip(value: unknown): FileSkip {
  return {
    chatId: readField(value, "chatId"),
    title: readField(value, "title"),
    reason: readField(value, "reason"),
  };
}

function readField(value: unknown, key: string): string {
  if (typeof value != "object" || value == null) {
    throw new Error("Chrome hold returned an unexpected project report.");
  }

  const field = Reflect.get(value, key);

  if (typeof field != "string") {
    throw new Error("Chrome hold returned an unexpected project report.");
  }

  return field;
}
