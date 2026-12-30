// Reads and changes projects and chats through ChatGPT's own service, and reads
// the fields of its answers.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  getChatGpt,
  getHttpKind,
  patchChatGpt,
} from "@/providers/chatgpt/chatgpt-api.ts";
import {
  parseMessageFields,
  parseStringField,
} from "@/providers/chatgpt/message-fields.ts";
import type {
  ChatMove,
  ChatProject,
  LooseChat,
} from "@/providers/chatgpt/projects/action.ts";

const projectListPath = "/backend-api/gizmos/snorlax/sidebar";
const conversationListLimit = 100;
const listPauseMilliseconds = 300;
const maxListPages = 50;
const changeCheckAttempts = 10;
const changeCheckPauseMilliseconds = 1_000;

export function hasMoreChatPages(
  chatsOnPageCount: number,
  fetchedPageCount: number,
  scrolls: number,
): boolean {
  if (chatsOnPageCount < conversationListLimit) {
    return false;
  }

  return fetchedPageCount < scrolls;
}

export async function listProjects(page: ChromeTab): Promise<ChatProject[]> {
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
    const httpKind = getHttpKind(http.status);

    if (httpKind == "rate-limited") {
      throw new Error(
        "ChatGPT rate-limited the project list (HTTP 429). Nothing was moved.",
      );
    }

    if (httpKind != "ok") {
      throw new Error(`ChatGPT project list failed with HTTP ${http.status}.`);
    }

    const sidebar = parseProjectSidebar(http.bodyText);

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

export async function findProjectId(
  page: ChromeTab,
  projectName: string,
): Promise<string> {
  const projects = await listProjects(page);

  return requireProjectId(projects, projectName);
}

export function requireProjectId(
  projects: ChatProject[],
  projectName: string,
): string {
  const namedProjects = projects.filter(function hasExactName(project) {
    return project.name == projectName;
  });
  const namedProject = namedProjects[0];

  if (namedProject == null) {
    throw new Error(`No project ${projectName}.`);
  }

  if (namedProjects.length > 1) {
    throw new Error(`Several projects are named ${projectName}.`);
  }

  return namedProject.id;
}

// ChatGPT's list can show a change a moment after the click.
export async function waitForProjectChange(
  page: ChromeTab,
  hasChanged: (projects: ChatProject[]) => boolean,
): Promise<boolean> {
  let attempt = 0;

  while (attempt < changeCheckAttempts) {
    const projects = await listProjectsAfterChange(page);

    if (hasChanged(projects)) {
      return true;
    }

    await setTimeout(changeCheckPauseMilliseconds);
    attempt += 1;
  }

  return false;
}

async function listProjectsAfterChange(
  page: ChromeTab,
): Promise<ChatProject[]> {
  try {
    return await listProjects(page);
  } catch (error) {
    throw new Error(
      "The change was sent, but it could not be checked. Look in ChatGPT before you repeat it.",
      { cause: error },
    );
  }
}

export async function listLooseChats(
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
    const httpKind = getHttpKind(http.status);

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

    const history = parseConversationPage(http.bodyText);

    for (const chat of history.chats) {
      chats.push(chat);
    }

    fetchedPageCount += 1;
    offset += history.chatsOnPageCount;

    const hasMore = hasMoreChatPages(
      history.chatsOnPageCount,
      fetchedPageCount,
      scrolls,
    );

    if (hasMore == false) {
      return {
        chats,
        capped: history.chatsOnPageCount >= conversationListLimit,
      };
    }

    await setTimeout(listPauseMilliseconds);
  }

  return { chats, capped: true };
}

export async function moveChat(
  page: ChromeTab,
  chatMove: ChatMove,
): Promise<"moved" | "rate-limited"> {
  const apiPath = `/backend-api/conversation/${encodeURIComponent(chatMove.chatId)}`;
  const moveCall = JSON.stringify({ gizmo_id: chatMove.projectId });

  const http = await patchChatGpt(page, apiPath, moveCall);
  const httpKind = getHttpKind(http.status);

  if (httpKind == "rate-limited") {
    return "rate-limited";
  }

  if (httpKind != "ok") {
    throw new Error(
      `ChatGPT rejected the move of "${chatMove.title}" (HTTP ${http.status}).`,
    );
  }

  const projectId = await getChatProjectId(page, chatMove.chatId);

  if (projectId != chatMove.projectId) {
    throw new Error(`ChatGPT did not confirm the move of "${chatMove.title}".`);
  }

  return "moved";
}

async function getChatProjectId(
  page: ChromeTab,
  chatId: string,
): Promise<string> {
  const apiPath = `/backend-api/conversation/${encodeURIComponent(chatId)}`;

  const http = await getChatGpt(page, apiPath);
  const httpKind = getHttpKind(http.status);

  if (httpKind == "rate-limited") {
    throw new Error("ChatGPT rate-limited a move (HTTP 429). Resume later.");
  }

  if (httpKind != "ok") {
    throw new Error(`ChatGPT returned HTTP ${http.status} for the chat.`);
  }

  return parseTemplateId(http.bodyText);
}

function parseProjectSidebar(httpMessage: string): {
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
    const project = parseProject(listedProject);

    if (project != null) {
      projects.push(project);
    }
  }

  const cursor = parseStringField(projectListFields["cursor"]);
  const sidebar: { projects: ChatProject[]; cursor?: string } = { projects };

  if (cursor != null && cursor.length > 0) {
    sidebar.cursor = cursor;
  }

  return sidebar;
}

function parseProject(listedProject: unknown): ChatProject | undefined {
  if (typeof listedProject != "object" || listedProject == null) {
    return undefined;
  }

  const gizmo = Reflect.get(listedProject, "gizmo");

  if (typeof gizmo != "object" || gizmo == null) {
    return undefined;
  }

  const id = parseStringField(Reflect.get(gizmo, "id"));
  const display = Reflect.get(gizmo, "display");

  if (id == null || typeof display != "object" || display == null) {
    return undefined;
  }

  const projectName = parseStringField(Reflect.get(display, "name"));

  const isProjectNameMissing = projectName == null || projectName.length == 0;

  if (isProjectNameMissing) {
    return undefined;
  }

  return { id, name: projectName };
}

function parseConversationPage(httpMessage: string): {
  chats: LooseChat[];
  total: number;
  chatsOnPageCount: number;
  filedCount: number;
} {
  const conversationListFields = parseMessageFields(
    httpMessage,
    "ChatGPT conversation list",
  );
  const listedChats = conversationListFields["items"];
  const chats: LooseChat[] = [];
  let filedCount = 0;
  let chatsOnPageCount = 0;

  if (Array.isArray(listedChats) == false) {
    throw new Error("ChatGPT conversation list did not include items.");
  }

  for (const listedChat of listedChats) {
    chatsOnPageCount += 1;

    if (typeof listedChat != "object" || listedChat == null) {
      continue;
    }

    const templateId = parseStringField(
      Reflect.get(listedChat, "conversation_template_id"),
    );
    // A project chat id starts with g-p-. A missing id is still loose.
    const isFiled = templateId?.startsWith("g-p-") == true;

    if (isFiled) {
      filedCount += 1;
      continue;
    }

    const id = parseStringField(Reflect.get(listedChat, "id"));
    const title = parseStringField(Reflect.get(listedChat, "title")) ?? "";

    if (id == null) {
      continue;
    }

    chats.push({ id, title });
  }

  const total = conversationListFields["total"];
  let totalCount = chatsOnPageCount;

  if (typeof total == "number") {
    totalCount = total;
  }

  return {
    chats,
    total: totalCount,
    chatsOnPageCount,
    filedCount,
  };
}

function parseTemplateId(httpMessage: string): string {
  const chatFields = parseMessageFields(httpMessage, "ChatGPT chat");
  const templateId = parseStringField(chatFields["conversation_template_id"]);

  if (templateId == null) {
    return "";
  }

  return templateId;
}
