// Lists ChatGPT projects and files loose chats into a project named in the title.
// A 429 or a pause stops the queue. Run the command again to continue the chats that are still loose.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { getChatGpt, patchChatGpt, pickHttpKind } from "./chatgpt-api.ts";
import { parseMessageFields, pickStringField } from "./message-fields.ts";

export interface ChatProject {
  id: string;
  name: string;
}

export interface LooseChat {
  id: string;
  title: string;
}

export interface ChatFiling {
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
  matches: ChatFiling[];
  skipped: FileSkip[];
}

export interface FileQueueReport {
  moved: ChatFiling[];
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
  matches: ChatFiling[];
  skipped: FileSkip[];
  moved: ChatFiling[];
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
export const DEFAULT_CHAT_SCROLLS = 80;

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

export function hasMoreChatPages(
  pageCount: number,
  fetchedPageCount: number,
  scrolls: number,
): boolean {
  if (pageCount < conversationListLimit) {
    return false;
  }

  return fetchedPageCount < scrolls;
}

export function planChatFilings(
  chats: readonly LooseChat[],
  projects: readonly ChatProject[],
): FilePlan {
  const filedChats: ChatFiling[] = [];
  const skipped: FileSkip[] = [];

  for (const chat of chats) {
    const titleProjects = findTitleProjects(chat.title, projects);
    const first = titleProjects[0];

    const hasNoTitleProject = titleProjects.length == 0;

    if (hasNoTitleProject) {
      skipped.push({
        chatId: chat.id,
        title: chat.title,
        reason: "no project name in the title",
      });
      continue;
    }

    const hasSeveralTitleProjects = titleProjects.length > 1 || first == null;

    if (hasSeveralTitleProjects) {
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

export function listChatsWithTitle(
  chats: readonly LooseChat[],
  title: string | undefined,
): LooseChat[] {
  if (title == null) {
    return [...chats];
  }

  const wanted = title.toLowerCase();
  const limited: LooseChat[] = [];

  for (const chat of chats) {
    if (chat.title.toLowerCase() == wanted) {
      limited.push(chat);
    }
  }

  return limited;
}

export async function moveChatFilings(
  page: ChromeTab,
  plannedFilings: readonly ChatFiling[],
  gapMilliseconds = fileGapMilliseconds,
  pauseSignal?: AbortSignal,
): Promise<FileQueueReport> {
  const moved: ChatFiling[] = [];
  let index = 0;

  while (index < plannedFilings.length) {
    const chatFiling = plannedFilings[index];

    if (chatFiling == null) {
      break;
    }

    const hasEarlierFile = index > 0;

    if (hasEarlierFile) {
      await waitBetweenMoves(gapMilliseconds, pauseSignal);
    }

    const isPaused = pauseSignal?.aborted == true;

    if (isPaused) {
      const chatsLeft = plannedFilings.length - index;

      return {
        moved,
        stopped: `Paused. ${chatsLeft} left. Run it again to continue.`,
      };
    }

    const moveStatus = await moveChat(page, chatFiling);

    if (moveStatus == "rate-limited") {
      const chatsLeft = plannedFilings.length - index;

      return {
        moved,
        stopped: `ChatGPT rate-limited a move (HTTP 429). ${chatsLeft} left.`,
      };
    }

    moved.push(chatFiling);
    index += 1;
  }

  return { moved };
}

// A pause ends the wait early, so the queue stops without one more move.
async function waitBetweenMoves(
  gapMilliseconds: number,
  pauseSignal: AbortSignal | undefined,
): Promise<void> {
  if (pauseSignal == null) {
    await setTimeout(gapMilliseconds);
    return;
  }

  try {
    await setTimeout(gapMilliseconds, undefined, { signal: pauseSignal });
  } catch (error) {
    if (pauseSignal.aborted) {
      return;
    }

    throw error;
  }
}

export function describeProjectReport(report: ProjectReport): string {
  const isPlainList =
    report.matches.length == 0 &&
    report.skipped.length == 0 &&
    report.moved.length == 0 &&
    report.notice == null;

  let reportLines = "";

  if (isPlainList) {
    for (const project of report.projects) {
      reportLines += `${project.name}\n`;
    }

    return reportLines;
  }

  for (const chatFiling of report.matches) {
    reportLines += `${chatFiling.title} -> ${chatFiling.projectName}\n`;
  }

  let looseCount = 0;

  for (const skip of report.skipped) {
    if (skip.reason == "no project name in the title") {
      looseCount += 1;
      continue;
    }

    reportLines += `skip ${skip.title}: ${skip.reason}\n`;
  }

  if (looseCount == 1) {
    reportLines += "1 chat stays loose.\n";
  }

  const hasSeveralLooseChats = looseCount > 1;

  if (hasSeveralLooseChats) {
    reportLines += `${looseCount} chats stay loose.\n`;
  }

  for (const chatFiling of report.moved) {
    reportLines += `moved ${chatFiling.title} -> ${chatFiling.projectName}\n`;
  }

  if (report.notice != null) {
    reportLines += `${report.notice}\n`;
  }

  const isReportBlank = reportLines.length == 0;

  if (isReportBlank) {
    return "No loose chats to file.\n";
  }

  return reportLines;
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
  action: FileChats,
  pauseSignal: AbortSignal | undefined,
): Promise<ProjectReport> {
  const projects = await listProjects(page);
  const history = await listLooseChats(page, action.scrolls);
  const loose = listChatsWithTitle(history.chats, action.title);
  const plan = planChatFilings(loose, projects);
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

  const queue = await moveChatFilings(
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

async function listProjects(page: ChromeTab): Promise<ChatProject[]> {
  const projects: ChatProject[] = [];
  let cursor: string | undefined;
  let fetchedPageCount = 0;
  let apiPath = projectListPath;

  while (fetchedPageCount < maxListPages) {
    apiPath = projectListPath;

    if (cursor != null) {
      apiPath = `${projectListPath}?cursor=${encodeURIComponent(cursor)}`;
    }

    const http = await getChatGpt(page, apiPath);
    const httpKind = pickHttpKind(http.status);

    if (httpKind == "rate-limited") {
      throw new Error(
        "ChatGPT rate-limited the project list (HTTP 429). Nothing was moved.",
      );
    }

    if (httpKind != "ok") {
      throw new Error(`ChatGPT project list failed with HTTP ${http.status}.`);
    }

    const sidebar = pickProjectSidebar(http.bodyText);

    for (const project of sidebar.projects) {
      projects.push(project);
    }

    fetchedPageCount += 1;
    cursor = sidebar.cursor;

    if (cursor == null || sidebar.projects.length == 0) {
      return projects;
    }

    await setTimeout(listPauseMilliseconds);
  }

  throw new Error(`ChatGPT project list had more than ${maxListPages} pages.`);
}

async function listLooseChats(
  page: ChromeTab,
  scrolls: number,
): Promise<{ chats: LooseChat[]; capped: boolean }> {
  const chats: LooseChat[] = [];
  let offset = 0;
  let fetchedPageCount = 0;

  while (fetchedPageCount < scrolls) {
    const apiPath =
      `/backend-api/conversations?offset=${offset}` +
      `&limit=${conversationListLimit}&order=updated`;
    const http = await getChatGpt(page, apiPath);
    const httpKind = pickHttpKind(http.status);

    if (httpKind == "rate-limited") {
      throw new Error(
        "ChatGPT rate-limited the conversation list (HTTP 429). Nothing was moved.",
      );
    }

    if (httpKind != "ok") {
      throw new Error(
        `ChatGPT conversation list failed with HTTP ${http.status}.`,
      );
    }

    const history = pickConversationPage(http.bodyText);

    for (const chat of history.chats) {
      chats.push(chat);
    }

    fetchedPageCount += 1;
    offset += history.pageCount;

    const hasMore = hasMoreChatPages(
      history.pageCount,
      fetchedPageCount,
      scrolls,
    );

    if (hasMore == false) {
      return { chats, capped: history.pageCount >= conversationListLimit };
    }

    await setTimeout(listPauseMilliseconds);
  }

  return { chats, capped: true };
}

async function moveChat(
  page: ChromeTab,
  chatFiling: ChatFiling,
): Promise<"moved" | "rate-limited"> {
  const apiPath = `/backend-api/conversation/${encodeURIComponent(chatFiling.chatId)}`;
  const moveCall = JSON.stringify({ gizmo_id: chatFiling.projectId });

  const http = await patchChatGpt(page, apiPath, moveCall);
  const httpKind = pickHttpKind(http.status);

  if (httpKind == "rate-limited") {
    return "rate-limited";
  }

  if (httpKind != "ok") {
    throw new Error(
      `ChatGPT rejected the move of "${chatFiling.title}" (HTTP ${http.status}).`,
    );
  }

  const projectId = await getChatProjectId(page, chatFiling.chatId);

  if (projectId != chatFiling.projectId) {
    throw new Error(
      `ChatGPT did not confirm the move of "${chatFiling.title}".`,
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
  const httpKind = pickHttpKind(http.status);

  if (httpKind == "rate-limited") {
    throw new Error("ChatGPT rate-limited a move (HTTP 429). Resume later.");
  }

  if (httpKind != "ok") {
    throw new Error(`ChatGPT returned HTTP ${http.status} for the chat.`);
  }

  return pickTemplateId(http.bodyText);
}

async function createProject(
  page: ChromeTab,
  projectName: string,
): Promise<void> {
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
    const openedSidebarMenu = await page.evaluate(
      clickNamedControl,
      "Project sidebar options",
    );

    if (openedSidebarMenu == true) {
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
    const projectControls = await page.evaluate(getProjectControls);

    throw new Error(
      `Could not find the new ChatGPT project button. ${projectControls}`,
    );
  }

  const didFill = await fillVisibleField(
    page,
    ['input[name="project-name"]'],
    projectName,
  );

  if (didFill == false) {
    throw new Error("ChatGPT project name field was not found.");
  }

  // Playwright's fill can leave the React field unchanged, so the submit stays disabled.
  await page.evaluate(commitProjectName, projectName);

  let saved = false;
  let attempt = 0;

  // The submit button stays disabled until the name is accepted.
  while (attempt < 10 && saved == false) {
    saved = await page.evaluate(clickEnabledProjectButton, "Create project");

    if (saved) {
      break;
    }

    await setTimeout(250);
    attempt += 1;
  }

  if (saved == false) {
    throw new Error("Could not create the ChatGPT project.");
  }
}

function commitProjectName(projectName: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const field = document.querySelector('input[name="project-name"]');

  if (field instanceof HTMLInputElement == false) {
    return false;
  }

  const prototype = Object.getPrototypeOf(field);
  const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");
  const setNativeField = descriptor?.set;

  if (setNativeField == null) {
    field.value = projectName;
  } else {
    setNativeField.call(field, projectName);
  }

  field.dispatchEvent(
    new InputEvent("input", {
      bubbles: true,
      data: projectName,
      inputType: "insertText",
    }),
  );
  field.dispatchEvent(new Event("change", { bubbles: true }));
  field.blur();

  return true;
}

function clickEnabledProjectButton(label: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const namedControls = document.querySelectorAll("button");
  let controlName = "";

  for (const namedControl of namedControls) {
    if (namedControl instanceof HTMLButtonElement == false) {
      continue;
    }

    if (namedControl.disabled) {
      continue;
    }

    controlName = namedControl.getAttribute("aria-label") ?? "";

    const isControlNameBlank = controlName.length == 0;

    if (isControlNameBlank) {
      controlName = namedControl.textContent ?? "";
    }

    controlName = controlName.replaceAll("\n", " ").trim();

    if (controlName != label) {
      continue;
    }

    namedControl.click();

    return true;
  }

  return false;
}

async function fillVisibleField(
  page: ChromeTab,
  selectors: readonly string[],
  typedWords: string,
): Promise<boolean> {
  let attempt = 0;
  let filled = false;

  while (attempt < 20) {
    filled = await page.fill(selectors, typedWords);

    if (filled) {
      return true;
    }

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
  let attempt = 0;
  let opened = false;

  while (attempt < 20) {
    opened = await page.evaluate(clickNamedControl, label);

    if (opened == true) {
      return true;
    }

    await setTimeout(250);
    attempt += 1;
  }

  return await page.clickText(project);
}

function clickNamedControl(label: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const namedControls = document.querySelectorAll("button, a");
  let controlName = "";

  for (const namedControl of namedControls) {
    controlName = namedControl.getAttribute("aria-label") ?? "";

    const isControlNameBlank = controlName.length == 0;

    if (isControlNameBlank) {
      controlName = namedControl.textContent ?? "";
    }

    controlName = controlName.replaceAll("\n", " ").trim();

    if (controlName != label) {
      continue;
    }

    if (namedControl instanceof HTMLElement) {
      namedControl.click();
    }

    return true;
  }

  return false;
}

function getProjectControls(): string {
  const projectButtons = document.querySelectorAll("button");
  let controlNotes = location.pathname;
  let buttonName = "";
  let notedCount = 0;
  let noisy = false;

  for (const projectButton of projectButtons) {
    if (notedCount == 15) {
      break;
    }

    buttonName = projectButton.getAttribute("aria-label") ?? "";
    buttonName = buttonName.replaceAll("\n", " ").trim();
    noisy = buttonName.includes("Start new chat");

    if (noisy == false) {
      noisy = buttonName.includes("Project actions");
    }

    if (noisy == false) {
      noisy = buttonName.includes("Pin project");
    }

    if (noisy == false) {
      noisy = buttonName.includes("Toggle project");
    }

    if (noisy) {
      continue;
    }

    const isButtonNameBlank = buttonName.length == 0;

    if (isButtonNameBlank) {
      buttonName = (projectButton.textContent ?? "")
        .replaceAll("\n", " ")
        .trim();
    }

    const isButtonNameStillBlank = buttonName.length == 0;

    if (isButtonNameStillBlank) {
      buttonName = "(blank)";
    }

    controlNotes += ` [${buttonName.slice(0, 40)}]`;
    notedCount += 1;
  }

  return controlNotes;
}

async function waitForProjectsPage(page: ChromeTab): Promise<void> {
  let attempt = 0;
  let projectControls = "";

  while (attempt < 20) {
    projectControls = await page.evaluate(getProjectControls);

    if (projectControls.includes("Create")) {
      return;
    }

    if (projectControls.includes("Project actions")) {
      return;
    }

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

  if (saved == false) {
    throw new Error("Could not save the ChatGPT project name.");
  }
}

function findTitleProjects(
  title: string,
  projects: readonly ChatProject[],
): ChatProject[] {
  // A name of 3 characters or more can sit inside a chat title.
  // "Bridge" matches "Bridge notes". "AI" is too short and matches nothing.
  const haystack = title.toLowerCase();
  const titleProjects: ChatProject[] = [];

  for (const project of projects) {
    const projectName = project.name.trim();

    const isProjectNameTooShort = projectName.length < minimumProjectNameLength;

    if (isProjectNameTooShort) {
      continue;
    }

    if (haystack.includes(projectName.toLowerCase())) {
      titleProjects.push(project);
    }
  }

  return titleProjects;
}

function pickProjectSidebar(httpMessage: string): {
  projects: ChatProject[];
  cursor?: string;
} {
  const projectListFields = parseMessageFields(
    httpMessage,
    "ChatGPT project list",
  );
  const listedProjects = projectListFields["items"];
  const projects: ChatProject[] = [];

  if (Array.isArray(listedProjects) == false) {
    throw new Error("ChatGPT project list did not include items.");
  }

  for (const listedProject of listedProjects) {
    const project = pickProject(listedProject);

    if (project != null) {
      projects.push(project);
    }
  }

  const cursor = pickStringField(projectListFields["cursor"]);
  const sidebar: { projects: ChatProject[]; cursor?: string } = { projects };

  if (cursor != null && cursor.length > 0) {
    sidebar.cursor = cursor;
  }

  return sidebar;
}

function pickProject(listedProject: unknown): ChatProject | undefined {
  if (typeof listedProject != "object" || listedProject == null) {
    return undefined;
  }

  const gizmo = Reflect.get(listedProject, "gizmo");

  if (typeof gizmo != "object" || gizmo == null) {
    return undefined;
  }

  const id = pickStringField(Reflect.get(gizmo, "id"));
  const display = Reflect.get(gizmo, "display");

  if (id == null || typeof display != "object" || display == null) {
    return undefined;
  }

  const projectName = pickStringField(Reflect.get(display, "name"));

  const isProjectNameMissing = projectName == null || projectName.length == 0;

  if (isProjectNameMissing) {
    return undefined;
  }

  return { id, name: projectName };
}

function pickConversationPage(httpMessage: string): {
  chats: LooseChat[];
  total: number;
  pageCount: number;
  filedCount: number;
} {
  const conversationListFields = parseMessageFields(
    httpMessage,
    "ChatGPT conversation list",
  );
  const listedChats = conversationListFields["items"];
  const chats: LooseChat[] = [];
  let filedCount = 0;
  let pageCount = 0;

  if (Array.isArray(listedChats) == false) {
    throw new Error("ChatGPT conversation list did not include items.");
  }

  for (const listedChat of listedChats) {
    pageCount += 1;

    if (typeof listedChat != "object" || listedChat == null) {
      continue;
    }

    const templateId = pickStringField(
      Reflect.get(listedChat, "conversation_template_id"),
    );
    // A project chat id starts with g-p-. A missing id is still loose.
    const isFiled = templateId?.startsWith("g-p-") == true;

    if (isFiled) {
      filedCount += 1;
      continue;
    }

    const id = pickStringField(Reflect.get(listedChat, "id"));
    const title = pickStringField(Reflect.get(listedChat, "title")) ?? "";

    if (id == null) {
      continue;
    }

    chats.push({ id, title });
  }

  const total = conversationListFields["total"];
  let totalCount = pageCount;

  if (typeof total == "number") {
    totalCount = total;
  }

  return { chats, total: totalCount, pageCount, filedCount };
}

function pickTemplateId(httpMessage: string): string {
  const chatFields = parseMessageFields(httpMessage, "ChatGPT chat");
  const templateId = pickStringField(chatFields["conversation_template_id"]);

  if (templateId == null) {
    return "";
  }

  return templateId;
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

function createEmptyProjectReport(
  projects: ChatProject[] = [],
  notice?: string,
): ProjectReport {
  const projectReport: ProjectReport = {
    projects,
    matches: [],
    skipped: [],
    moved: [],
  };

  if (notice != null) {
    projectReport.notice = notice;
  }

  return projectReport;
}
