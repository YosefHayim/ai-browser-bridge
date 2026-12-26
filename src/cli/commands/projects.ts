// Lists, creates, renames, files, and deletes ChatGPT projects.
// A dry run prints the matches and moves nothing. Delete confirms on the projects page.
// Ctrl+C during filing pauses it after the chat being moved.

import { callThroughChromeHold } from "@/chrome-hold/chrome-hold.ts";
import { pickHoldAddress } from "@/chrome-hold/fresh-hold.ts";
import { getSettings } from "@/cli/settings.ts";
import { removeTerminalControls } from "@/common/terminal-controls.ts";
import {
  type ChatFiling,
  type ChatProject,
  DEFAULT_CHAT_SCROLLS,
  describeProjectReport,
  type FileSkip,
  type ProjectAction,
  type ProjectReport,
} from "@/providers/chatgpt/project-list.ts";
import { requireChatGptCommand } from "@/providers/sites/open-site.ts";
import type { CliOptionValues } from "../parse-args.ts";
import { pickProjectDeleteWords, runDesk } from "./chat-desk.ts";

export async function runProjects(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  requireChatGptCommand("Projects", flags.provider);

  const deleteWords = pickProjectDeleteWords(positionals);

  if (deleteWords != null) {
    await runDesk(flags, deleteWords);
    return;
  }

  const scrolls = pickScrollCount(flags.scrolls);
  const action = pickProjectCommand(positionals, flags.dryRun == true, scrolls);
  const settings = await getSettings(flags);
  const isFilingChats = action.name == "file" && action.dryRun == false;

  if (isFilingChats) {
    process.once("SIGINT", pauseFiling);
  }

  const holdAnswer = await callThroughChromeHold({
    kind: "projects",
    address: pickHoldAddress(settings),
    action,
  });

  const projectReport = pickProjectReport(holdAnswer.heldMessage);

  if (flags.asJson) {
    console.log(JSON.stringify(projectReport, null, 2));
    return;
  }

  process.stdout.write(
    removeTerminalControls(describeProjectReport(projectReport)),
  );
}

// Quitting closes the hold socket, and the hold stops before the next move.
function pauseFiling(): void {
  process.stderr.write(
    "Pausing. The chat being moved finishes, then filing stops. Run it again to continue.\n",
  );
  process.exit(130);
}

export function pickScrollCount(scrollFlag: string | undefined): number {
  const isScrollFlagBlank = scrollFlag == null || scrollFlag.length == 0;

  if (isScrollFlagBlank) {
    return DEFAULT_CHAT_SCROLLS;
  }

  const scrolls = Number(scrollFlag);
  const isWholeNumber = Number.isInteger(scrolls) && scrolls > 0;

  if (isWholeNumber == false) {
    throw new Error("Pass the number of scrolls as a whole number.");
  }

  return scrolls;
}

export function pickProjectCommand(
  positionals: readonly string[],
  dryRun: boolean,
  scrolls = DEFAULT_CHAT_SCROLLS,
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

    if (project.length == 0) {
      throw new Error("Pass the project name.");
    }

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

    if (title.length > 0) {
      action.title = title;
    }

    return action;
  }

  throw new Error("Use list, create, rename, or file.");
}

function pickProjectReport(heldReport: unknown): ProjectReport {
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
    projects: projects.map(pickProject),
    matches: filedChats.map(pickChatFiling),
    skipped: skipped.map(pickSkip),
    moved: moved.map(pickChatFiling),
  };
  const notice = Reflect.get(heldReport, "notice");

  if (typeof notice == "string") {
    projectReport.notice = notice;
  }

  return projectReport;
}

function pickProject(heldProject: unknown): ChatProject {
  const id = pickField(heldProject, "id");
  const projectName = pickField(heldProject, "name");

  return { id, name: projectName };
}

function pickChatFiling(heldFiling: unknown): ChatFiling {
  return {
    chatId: pickField(heldFiling, "chatId"),
    title: pickField(heldFiling, "title"),
    projectId: pickField(heldFiling, "projectId"),
    projectName: pickField(heldFiling, "projectName"),
  };
}

function pickSkip(heldSkip: unknown): FileSkip {
  return {
    chatId: pickField(heldSkip, "chatId"),
    title: pickField(heldSkip, "title"),
    reason: pickField(heldSkip, "reason"),
  };
}

function pickField(heldObject: unknown, key: string): string {
  if (typeof heldObject != "object" || heldObject == null) {
    throw new Error("Chrome hold returned an unexpected project report.");
  }

  const field = Reflect.get(heldObject, key);

  if (typeof field != "string") {
    throw new Error("Chrome hold returned an unexpected project report.");
  }

  return field;
}
