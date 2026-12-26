// Runs one project action: list, create, rename, or file loose chats into the
// project named in their title.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type {
  MoveChatsAction,
  ProjectAction,
  ProjectReport,
} from "@/providers/chatgpt/projects/action.ts";
import {
  listLooseChats,
  listProjects,
} from "@/providers/chatgpt/projects/api.ts";
import {
  fileGapMilliseconds,
  listChatsWithTitle,
  moveChatsToProjects,
  planChatMoves,
} from "@/providers/chatgpt/projects/move-chats.ts";
import {
  createProject,
  renameProject,
} from "@/providers/chatgpt/projects/page.ts";
import { createEmptyProjectReport } from "@/providers/chatgpt/projects/report.ts";

export async function runProjectAction(
  page: ChromeTab,
  action: ProjectAction,
  pauseSignal?: AbortSignal,
): Promise<ProjectReport> {
  if (action.name == "list") {
    return await listReport(page);
  }

  if (action.name == "create") {
    return await createReport(page, action.project);
  }

  if (action.name == "rename") {
    return await renameReport(page, action.project, action.nextName);
  }

  if (action.name == "file") {
    return await fileLooseChats(page, action, pauseSignal);
  }

  throw new Error("Use list, create, rename, or file.");
}

async function listReport(page: ChromeTab): Promise<ProjectReport> {
  const projects = await listProjects(page);

  return createEmptyProjectReport(projects);
}

async function createReport(
  page: ChromeTab,
  project: string | undefined,
): Promise<ProjectReport> {
  const projectName = requireProjectName(project, "Pass the project name.");

  await createProject(page, projectName);

  return createEmptyProjectReport([], `Created ${projectName}.`);
}

async function renameReport(
  page: ChromeTab,
  project: string | undefined,
  nextName: string | undefined,
): Promise<ProjectReport> {
  const current = requireProjectName(
    project,
    "Pass the project name and the new name.",
  );
  const renamed = requireProjectName(
    nextName,
    "Pass the project name and the new name.",
  );

  await renameProject(page, current, renamed);

  return createEmptyProjectReport([], `Renamed ${current} to ${renamed}.`);
}

async function fileLooseChats(
  page: ChromeTab,
  action: MoveChatsAction,
  pauseSignal: AbortSignal | undefined,
): Promise<ProjectReport> {
  const projects = await listProjects(page);
  const history = await listLooseChats(page, action.scrolls);
  const loose = listChatsWithTitle(history.chats, action.title);
  const plan = planChatMoves(loose, projects);
  const projectReport = createEmptyProjectReport(projects);
  let notice = "";

  projectReport.matches = plan.matches;
  projectReport.skipped = plan.skipped;

  if (history.capped) {
    notice =
      `Stopped after ${action.scrolls} scrolls. ` +
      "More chats may still be unloaded.";
  }

  if (action.dryRun) {
    const hasNotice = notice.length > 0;

    if (hasNotice) {
      notice += " ";
    }

    notice += "Dry run. Nothing was moved.";
    projectReport.notice = notice;
    return projectReport;
  }

  const queue = await moveChatsToProjects(
    page,
    plan.matches,
    fileGapMilliseconds,
    pauseSignal,
  );

  projectReport.moved = queue.moved;

  if (queue.stopped != null) {
    const hasNotice = notice.length > 0;

    if (hasNotice) {
      notice += " ";
    }

    notice += queue.stopped;
  }

  const hasNotice = notice.length > 0;

  if (hasNotice) {
    projectReport.notice = notice;
  }

  return projectReport;
}

function requireProjectName(
  projectName: string | undefined,
  failure: string,
): string {
  if (projectName == null) {
    throw new Error(failure);
  }

  const trimmed = projectName.trim();

  if (trimmed.length == 0) {
    throw new Error(failure);
  }

  return trimmed;
}
