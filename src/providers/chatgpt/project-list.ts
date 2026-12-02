// Lists ChatGPT projects and files loose chats into a project named in the title.
// A 429 stops the queue. Run the command again to continue the chats that are still loose.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { getChatGpt, patchChatGpt, readHttpKind } from "./chatgpt-api.ts";

export interface ChatProject {
  id: string;
  name: string;
}

export interface LooseChat {
  id: string;
  title: string;
}

export interface FileMatch {
  chatId: string;
  title: string;
  projectId: string;
  projectName: string;
}

export interface FileSkip {
  chatId: string;
  title: string;
  reason: string;
}

export interface FilePlan {
  matches: FileMatch[];
  skipped: FileSkip[];
}

export interface FileQueueResult {
  moved: FileMatch[];
  stopped?: string;
}

export interface ProjectEdit {
  name: "list" | "create" | "rename";
  project?: string;
  nextName?: string;
  dryRun: boolean;
}

export interface FileChats {
  name: "file";
  title?: string;
  dryRun: boolean;
  scrolls: number;
}

export type ProjectAction = ProjectEdit | FileChats;

export interface ProjectReport {
  projects: ChatProject[];
  matches: FileMatch[];
  skipped: FileSkip[];
  moved: FileMatch[];
  notice?: string;
}

const projectListPath = "/backend-api/gizmos/snorlax/sidebar";
const conversationListLimit = 100;
const listPauseMilliseconds = 300;
const fileGapMilliseconds = 15_000;
const maxListPages = 50;
const minimumProjectNameLength = 3;

// Each scroll asks for the next screen of chats. ChatGPT's total grows by
// about one page, so a full page means the rest are still unloaded.
export const defaultChatScrolls = 80;

export async function runProjectAction(
  page: ChromeTab,
  action: ProjectAction,
): Promise<ProjectReport> {
  if (action.name == "list") return await listReport(page);
  if (action.name == "create") return await createReport(page, action.project);
  if (action.name == "rename") {
    return await renameReport(page, action.project, action.nextName);
  }

  if (action.name == "file") return await fileReport(page, action);

  throw new Error("Use list, create, rename, or file.");
}

export function chatPageHasMore(
  pageCount: number,
  pagesRead: number,
  scrolls: number,
): boolean {
  if (pageCount < conversationListLimit) return false;

  return pagesRead < scrolls;
}

export function matchLooseChats(
  chats: readonly LooseChat[],
  projects: readonly ChatProject[],
): FilePlan {
  const filedChats: FileMatch[] = [];
  const skipped: FileSkip[] = [];

  for (const chat of chats) {
    const found = findTitleProjects(chat.title, projects);
    const first = found[0];

    if (found.length == 0) {
      skipped.push({
        chatId: chat.id,
        title: chat.title,
        reason: "no project name in the title",
      });
      continue;
    }

    if (found.length > 1 || first == null) {
      skipped.push({
        chatId: chat.id,
        title: chat.title,
        reason: "matches more than one project",
      });
      continue;
    }

    filedChats.push({
      chatId: chat.id,
      title: chat.title,
      projectId: first.id,
      projectName: first.name,
    });
  }

  return { matches: filedChats, skipped };
}

export function limitChats(
  chats: readonly LooseChat[],
  title: string | undefined,
): LooseChat[] {
  if (title == null) return [...chats];

  const wanted = title.toLowerCase();
  const limited: LooseChat[] = [];

  for (const chat of chats) {
    if (chat.title.toLowerCase() == wanted) limited.push(chat);
  }

  return limited;
}

export async function fileMatches(
  page: ChromeTab,
  plannedFilings: readonly FileMatch[],
  gapMilliseconds = fileGapMilliseconds,
): Promise<FileQueueResult> {
  const moved: FileMatch[] = [];
  var index = 0;

  while (index < plannedFilings.length) {
    const fileMatch = plannedFilings[index];

    if (fileMatch == null) break;
    const hasEarlierFile = index > 0;

    if (hasEarlierFile) await setTimeout(gapMilliseconds);

    const moveStatus = await moveChat(page, fileMatch);

    if (moveStatus == "rate-limited") {
      const left = plannedFilings.length - index;

      return {
        moved,
        stopped: `ChatGPT rate-limited a move (HTTP 429). ${left} left.`,
      };
    }

    moved.push(fileMatch);
    index += 1;
  }

  return { moved };
}

export function formatProjectReport(report: ProjectReport): string {
  const isPlainList =
    report.matches.length == 0 &&
    report.skipped.length == 0 &&
    report.moved.length == 0 &&
    report.notice == null;

  let lines = "";

  if (isPlainList) {
    for (const project of report.projects) {
      lines += `${project.name}\n`;
    }

    return lines;
  }

  for (const fileMatch of report.matches) {
    lines += `${fileMatch.title} -> ${fileMatch.projectName}\n`;
  }

  var looseCount = 0;

  for (const skip of report.skipped) {
    if (skip.reason == "no project name in the title") {
      looseCount += 1;
      continue;
    }

    lines += `skip ${skip.title}: ${skip.reason}\n`;
  }

  if (looseCount == 1) lines += "1 chat stays loose.\n";
  if (looseCount > 1) lines += `${looseCount} chats stay loose.\n`;

  for (const fileMatch of report.moved) {
    lines += `moved ${fileMatch.title} -> ${fileMatch.projectName}\n`;
  }

  if (report.notice != null) lines += `${report.notice}\n`;
  if (lines.length == 0) return "No loose chats to file.\n";

  return lines;
}

async function listReport(page: ChromeTab): Promise<ProjectReport> {
  const projects = await listProjects(page);

  return emptyReport(projects);
}

async function createReport(
  page: ChromeTab,
  project: string | undefined,
): Promise<ProjectReport> {
  const name = requireProjectName(project, "Pass the project name.");

  await createProject(page, name);

  return emptyReport([], `Created ${name}.`);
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

  return emptyReport([], `Renamed ${current} to ${renamed}.`);
}

async function fileReport(
  page: ChromeTab,
  action: FileChats,
): Promise<ProjectReport> {
  const projects = await listProjects(page);
  const history = await listLooseChats(page, action.scrolls);
  const loose = limitChats(history.chats, action.title);
  const plan = matchLooseChats(loose, projects);
  const report = emptyReport(projects);
  var notice = "";

  report.matches = plan.matches;
  report.skipped = plan.skipped;

  if (history.capped) {
    notice =
      `Stopped after ${action.scrolls} scrolls. ` +
      "More chats may still be unloaded.";
  }

  if (action.dryRun) {
    if (notice.length > 0) notice += " ";

    notice += "Dry run. Nothing was moved.";
    report.notice = notice;
    return report;
  }

  const queue = await fileMatches(page, plan.matches);

  report.moved = queue.moved;

  if (queue.stopped != null) {
    if (notice.length > 0) notice += " ";

    notice += queue.stopped;
  }

  if (notice.length > 0) report.notice = notice;

  return report;
}

async function listProjects(page: ChromeTab): Promise<ChatProject[]> {
  const projects: ChatProject[] = [];
  var cursor: string | undefined;
  var pagesRead = 0;
  var apiPath = projectListPath;

  while (pagesRead < maxListPages) {
    apiPath = projectListPath;

    if (cursor != null) {
      apiPath = `${projectListPath}?cursor=${encodeURIComponent(cursor)}`;
    }

    const http = await getChatGpt(page, apiPath);
    const kind = readHttpKind(http.status);

    if (kind == "rate-limited") {
      throw new Error(
        "ChatGPT rate-limited the project list (HTTP 429). Nothing was moved.",
      );
    }

    if (kind != "ok") {
      throw new Error(`ChatGPT project list failed with HTTP ${http.status}.`);
    }

    const sidebar = readProjectSidebar(http.bodyText);

    for (const project of sidebar.projects) projects.push(project);

    pagesRead += 1;
    cursor = sidebar.cursor;

    if (cursor == null || sidebar.projects.length == 0) return projects;

    await setTimeout(listPauseMilliseconds);
  }

  throw new Error(`ChatGPT project list had more than ${maxListPages} pages.`);
}

async function listLooseChats(
  page: ChromeTab,
  scrolls: number,
): Promise<{ chats: LooseChat[]; capped: boolean }> {
  const chats: LooseChat[] = [];
  var offset = 0;
  var pagesRead = 0;

  while (pagesRead < scrolls) {
    const apiPath =
      `/backend-api/conversations?offset=${offset}` +
      `&limit=${conversationListLimit}&order=updated`;
    const http = await getChatGpt(page, apiPath);
    const kind = readHttpKind(http.status);

    if (kind == "rate-limited") {
      throw new Error(
        "ChatGPT rate-limited the conversation list (HTTP 429). Nothing was moved.",
      );
    }

    if (kind != "ok") {
      throw new Error(
        `ChatGPT conversation list failed with HTTP ${http.status}.`,
      );
    }

    const history = readConversationPage(http.bodyText);

    for (const chat of history.chats) chats.push(chat);

    pagesRead += 1;
    offset += history.pageCount;

    const hasMore = chatPageHasMore(history.pageCount, pagesRead, scrolls);

    if (hasMore == false) {
      return { chats, capped: history.pageCount >= conversationListLimit };
    }

    await setTimeout(listPauseMilliseconds);
  }

  return { chats, capped: true };
}

async function moveChat(
  page: ChromeTab,
  fileMatch: FileMatch,
): Promise<"moved" | "rate-limited"> {
  const apiPath = `/backend-api/conversation/${encodeURIComponent(fileMatch.chatId)}`;
  const patchText = JSON.stringify({ gizmo_id: fileMatch.projectId });

  const http = await patchChatGpt(page, apiPath, patchText);
  const kind = readHttpKind(http.status);

  if (kind == "rate-limited") return "rate-limited";

  if (kind != "ok") {
    throw new Error(
      `ChatGPT rejected the move of "${fileMatch.title}" (HTTP ${http.status}).`,
    );
  }

  const projectId = await getChatProjectId(page, fileMatch.chatId);

  if (projectId != fileMatch.projectId) {
    throw new Error(
      `ChatGPT did not confirm the move of "${fileMatch.title}".`,
    );
  }

  return "moved";
}

async function getChatProjectId(
  page: ChromeTab,
  chatId: string,
): Promise<string> {
  const apiPath = `/backend-api/conversation/${encodeURIComponent(chatId)}`;

  const http = await getChatGpt(page, apiPath);
  const kind = readHttpKind(http.status);

  if (kind == "rate-limited") {
    throw new Error("ChatGPT rate-limited a move (HTTP 429). Resume later.");
  }

  if (kind != "ok") {
    throw new Error(`ChatGPT returned HTTP ${http.status} for the chat.`);
  }

  return readTemplateId(http.bodyText);
}

async function createProject(page: ChromeTab, name: string): Promise<void> {
  // The add button is on the projects page, and it appears after the sidebar item is hovered.
  await page.goto("https://chatgpt.com/projects");
  await page.hover('[data-testid="sidebar-item-projects"]');
  await waitForProjectsPage(page);

  const opened = await page.clickFirst([
    'button[aria-label="Add new project"]',
    'button[aria-label="New project"]',
  ]);
  let openedMenu = opened;

  if (openedMenu == false) {
    const clicked = await page.evaluate(clickNamedControl, "Add new project");

    openedMenu = clicked == true;
  }

  if (openedMenu == false) {
    const clicked = await page.evaluate(clickNamedControl, "New project");

    openedMenu = clicked == true;
  }

  if (openedMenu == false) {
    const clicked = await page.evaluate(clickNamedControl, "Create project");

    openedMenu = clicked == true;
  }

  if (openedMenu == false) {
    const openedOptions = await page.evaluate(
      clickNamedControl,
      "Project sidebar options",
    );

    if (openedOptions == true) {
      await setTimeout(300);

      const clicked = await page.evaluate(clickNamedControl, "New project");

      openedMenu = clicked == true;
    }
  }

  if (openedMenu == false) {
    const clicked = await page.evaluate(clickNamedControl, "Create");

    openedMenu = clicked == true;
  }

  if (openedMenu == false) {
    const found = await page.evaluate(readProjectControls);

    throw new Error(`Could not find the new ChatGPT project button. ${found}`);
  }

  const didFill = await fillVisibleField(
    page,
    ['input[name="project-name"]'],
    name,
  );

  if (didFill == false) {
    throw new Error("ChatGPT project name field was not found.");
  }

  const saved = await page.clickText("Create project");

  if (saved == false) throw new Error("Could not create the ChatGPT project.");
}

async function fillVisibleField(
  page: ChromeTab,
  selectors: readonly string[],
  typedWords: string,
): Promise<boolean> {
  var attempt = 0;
  var filled = false;

  while (attempt < 20) {
    filled = await page.fill(selectors, typedWords);

    if (filled) return true;

    await setTimeout(250);
    attempt += 1;
  }

  return false;
}

async function openProjectActions(
  page: ChromeTab,
  project: string,
): Promise<boolean> {
  // The projects table mounts rows after the page paints, and a long list
  // keeps the rest out of the DOM until the search box filters them in.
  const label = `Project actions for ${project}`;
  var attempt = 0;
  var opened = false;

  while (attempt < 20) {
    opened = await page.evaluate(clickNamedControl, label);

    if (opened == true) return true;

    await setTimeout(250);
    attempt += 1;
  }

  return await page.clickText(project);
}

function clickNamedControl(label: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const nodes = document.querySelectorAll("button, a");
  var name = "";

  for (const node of nodes) {
    name = node.getAttribute("aria-label") ?? "";

    if (name.length == 0) name = node.textContent ?? "";

    name = name.replaceAll("\n", " ").trim();

    if (name != label) continue;
    if (node instanceof HTMLElement) node.click();

    return true;
  }

  return false;
}

function readProjectControls(): string {
  const nodes = document.querySelectorAll("button");
  var report = location.pathname;
  var name = "";
  var seen = 0;
  var noisy = false;

  for (const node of nodes) {
    if (seen == 15) break;

    name = node.getAttribute("aria-label") ?? "";
    name = name.replaceAll("\n", " ").trim();
    noisy = name.includes("Start new chat");

    if (noisy == false) noisy = name.includes("Project actions");
    if (noisy == false) noisy = name.includes("Pin project");
    if (noisy == false) noisy = name.includes("Toggle project");
    if (noisy) continue;
    if (name.length == 0) {
      name = (node.textContent ?? "").replaceAll("\n", " ").trim();
    }

    if (name.length == 0) name = "(blank)";

    report += ` [${name.slice(0, 40)}]`;
    seen += 1;
  }

  return report;
}

async function waitForProjectsPage(page: ChromeTab): Promise<void> {
  var attempt = 0;
  var found = "";

  while (attempt < 20) {
    found = await page.evaluate(readProjectControls);

    if (found.includes("Create")) return;
    if (found.includes("Project actions")) return;

    await setTimeout(250);
    attempt += 1;
  }
}

async function renameProject(
  page: ChromeTab,
  project: string,
  nextName: string,
): Promise<void> {
  await page.goto("https://chatgpt.com/projects");
  await waitForProjectsPage(page);
  await page.fill(['input[placeholder="Search projects"]'], project);

  const opened = await openProjectActions(page, project);

  if (opened == false) {
    throw new Error(`Could not find the ChatGPT project ${project}.`);
  }

  const settings = await page.clickText("Project settings");

  if (settings == false) {
    throw new Error("Could not open ChatGPT project settings.");
  }

  const didFill = await fillVisibleField(
    page,
    ['input[aria-label="Project name"]', 'input[name="project-name"]'],
    nextName,
  );

  if (didFill == false) {
    throw new Error("ChatGPT project name field was not found.");
  }

  const saved = await page.clickText("Save");

  if (saved == false)
    throw new Error("Could not save the ChatGPT project name.");
}

function findTitleProjects(
  title: string,
  projects: readonly ChatProject[],
): ChatProject[] {
  // A name of 3 characters or more can sit inside a chat title.
  // "Bridge" matches "Bridge notes". "AI" is too short and matches nothing.
  const haystack = title.toLowerCase();
  const found: ChatProject[] = [];

  for (const project of projects) {
    const name = project.name.trim();

    if (name.length < minimumProjectNameLength) continue;
    if (haystack.includes(name.toLowerCase())) found.push(project);
  }

  return found;
}

function readProjectSidebar(httpText: string): {
  projects: ChatProject[];
  cursor?: string;
} {
  const projectListFields = readObject(httpText, "ChatGPT project list");
  const listedProjects = projectListFields["items"];
  const projects: ChatProject[] = [];

  if (Array.isArray(listedProjects) == false) {
    throw new Error("ChatGPT project list did not include items.");
  }

  for (const listedProject of listedProjects) {
    const project = readProject(listedProject);

    if (project != null) projects.push(project);
  }

  const cursor = readText(projectListFields["cursor"]);
  const sidebar: { projects: ChatProject[]; cursor?: string } = { projects };

  if (cursor != null && cursor.length > 0) sidebar.cursor = cursor;

  return sidebar;
}

function readProject(listedProject: unknown): ChatProject | undefined {
  if (typeof listedProject != "object" || listedProject == null)
    return undefined;

  const gizmo = Reflect.get(listedProject, "gizmo");

  if (typeof gizmo != "object" || gizmo == null) return undefined;

  const id = readText(Reflect.get(gizmo, "id"));
  const display = Reflect.get(gizmo, "display");

  if (id == null || typeof display != "object" || display == null) {
    return undefined;
  }

  const name = readText(Reflect.get(display, "name"));

  if (name == null || name.length == 0) return undefined;

  return { id, name };
}

function readConversationPage(httpText: string): {
  chats: LooseChat[];
  total: number;
  pageCount: number;
  filedCount: number;
} {
  const conversationListFields = readObject(
    httpText,
    "ChatGPT conversation list",
  );
  const listedChats = conversationListFields["items"];
  const chats: LooseChat[] = [];
  var filedCount = 0;
  var pageCount = 0;

  if (Array.isArray(listedChats) == false) {
    throw new Error("ChatGPT conversation list did not include items.");
  }

  for (const listedChat of listedChats) {
    pageCount += 1;

    if (typeof listedChat != "object" || listedChat == null) continue;

    const templateId = readText(
      Reflect.get(listedChat, "conversation_template_id"),
    );
    // A project chat id starts with g-p-. A missing id is still loose.
    const isFiled = templateId?.startsWith("g-p-") == true;

    if (isFiled) {
      filedCount += 1;
      continue;
    }

    const id = readText(Reflect.get(listedChat, "id"));
    const title = readText(Reflect.get(listedChat, "title")) ?? "";

    if (id == null) continue;

    chats.push({ id, title });
  }

  const total = conversationListFields["total"];
  var totalCount = pageCount;

  if (typeof total == "number") totalCount = total;

  return { chats, total: totalCount, pageCount, filedCount };
}

function readTemplateId(httpText: string): string {
  const chatFields = readObject(httpText, "ChatGPT chat");
  const templateId = readText(chatFields["conversation_template_id"]);

  if (templateId == null) return "";

  return templateId;
}

function readObject(httpText: string, label: string): Record<string, unknown> {
  let parsed: unknown;

  try {
    parsed = JSON.parse(httpText);
  } catch {
    throw new Error(`${label} was not JSON.`);
  }

  if (typeof parsed != "object" || parsed == null || Array.isArray(parsed)) {
    throw new Error(`${label} was not an object.`);
  }

  const copiedFields: Record<string, unknown> = {};

  for (const [key, field] of Object.entries(parsed)) {
    copiedFields[key] = field;
  }

  return copiedFields;
}

function readText(field: unknown): string | undefined {
  if (typeof field != "string") return undefined;

  return field;
}

function requireProjectName(name: string | undefined, failure: string): string {
  if (name == null) throw new Error(failure);

  const trimmed = name.trim();

  if (trimmed.length == 0) throw new Error(failure);

  return trimmed;
}

function emptyReport(
  projects: ChatProject[] = [],
  notice?: string,
): ProjectReport {
  const report: ProjectReport = {
    projects,
    matches: [],
    skipped: [],
    moved: [],
  };

  if (notice != null) report.notice = notice;

  return report;
}
