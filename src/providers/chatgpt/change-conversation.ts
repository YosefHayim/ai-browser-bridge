// Renames, archives, and moves a ChatGPT conversation, and reads history.
// History is the conversation list, not the open sidebar.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { getChatGpt, patchChatGpt, pickHttpKind } from "./chatgpt-api.ts";
import { parseMessageFields, pickStringField } from "./message-fields.ts";
import { runProjectAction } from "./project-list.ts";

export interface HistoryConversation {
  id: string;
  title: string;
  href: string;
}

interface ListedConversation {
  id: string;
  title: string;
  href: string;
  inProject: boolean;
}

const historyPageSize = 100;
const historyPageCap = 80;
const historyPauseMilliseconds = 300;
const chatgptOrigin = "https://chatgpt.com";

export async function renameConversation(
  page: ChromeTab,
  conversationId: string,
  nextTitle: string,
): Promise<void> {
  const id = requireConversationId(conversationId);
  const trimmedTitle = nextTitle.trim();
  const isTitleBlank = trimmedTitle.length == 0;

  if (isTitleBlank) throw new Error("Pass the new title.");

  const apiPath = getConversationApiPath(id);
  const renameHttp = await patchChatGpt(
    page,
    apiPath,
    JSON.stringify({ title: trimmedTitle }),
  );

  requireConversationHttp(renameHttp, "rename", id);

  const confirmHttp = await getChatGpt(page, apiPath);

  requireConversationHttp(confirmHttp, "rename check", id);

  const confirmedTitle = pickTitle(confirmHttp.bodyText);
  const isTitleUnconfirmed = confirmedTitle != trimmedTitle;

  if (isTitleUnconfirmed) {
    throw new Error(`ChatGPT did not confirm the new title for ${id}.`);
  }
}

export async function archiveConversation(
  page: ChromeTab,
  conversationId: string,
): Promise<void> {
  const id = requireConversationId(conversationId);
  const apiPath = getConversationApiPath(id);
  const archiveHttp = await patchChatGpt(
    page,
    apiPath,
    JSON.stringify({ is_archived: true }),
  );

  requireConversationHttp(archiveHttp, "archive", id);

  const confirmHttp = await getChatGpt(page, apiPath);

  requireConversationHttp(confirmHttp, "archive check", id);

  const isArchiveUnconfirmed = isArchived(confirmHttp.bodyText) == false;

  if (isArchiveUnconfirmed) {
    throw new Error(`ChatGPT did not confirm the archive of ${id}.`);
  }
}

export async function moveConversation(
  page: ChromeTab,
  conversationId: string,
  projectName: string,
): Promise<void> {
  const id = requireConversationId(conversationId);
  const trimmedName = projectName.trim();
  const isNameBlank = trimmedName.length == 0;

  if (isNameBlank) throw new Error("Pass the project name.");

  const projectId = await findProjectId(page, trimmedName);
  const apiPath = getConversationApiPath(id);
  const currentHttp = await getChatGpt(page, apiPath);

  requireConversationHttp(currentHttp, "lookup", id);

  const currentProjectId = pickTemplateId(currentHttp.bodyText);
  const isAlreadyFiled = currentProjectId == projectId;

  if (isAlreadyFiled) return;

  const moveHttp = await patchChatGpt(
    page,
    apiPath,
    JSON.stringify({ gizmo_id: projectId }),
  );

  requireConversationHttp(moveHttp, "move", id);

  const confirmHttp = await getChatGpt(page, apiPath);

  requireConversationHttp(confirmHttp, "move check", id);

  const confirmedProjectId = pickTemplateId(confirmHttp.bodyText);
  const isMoveUnconfirmed = confirmedProjectId != projectId;

  if (isMoveUnconfirmed) {
    throw new Error(`ChatGPT did not confirm the move of ${id}.`);
  }
}

export async function listLooseConversations(
  page: ChromeTab,
): Promise<HistoryConversation[]> {
  const history = await listHistory(page);
  const looseConversations: HistoryConversation[] = [];

  for (const conversation of history) {
    if (conversation.inProject) continue;

    looseConversations.push(pickHistoryConversation(conversation));
  }

  return looseConversations;
}

export async function searchConversationHistory(
  page: ChromeTab,
  query: string,
): Promise<HistoryConversation[]> {
  const needle = query.trim().toLowerCase();
  const isQueryBlank = needle.length == 0;

  if (isQueryBlank) return [];

  const history = await listHistory(page);
  const foundConversations: HistoryConversation[] = [];

  for (const conversation of history) {
    const title = conversation.title.toLowerCase();
    const isTitleHit = title.includes(needle);
    const isIdHit = conversation.id.toLowerCase() == needle;

    if (isTitleHit == false && isIdHit == false) continue;

    foundConversations.push(pickHistoryConversation(conversation));
  }

  return foundConversations;
}

async function findProjectId(
  page: ChromeTab,
  projectName: string,
): Promise<string> {
  const projectReport = await runProjectAction(page, {
    name: "list",
    dryRun: true,
  });
  const projectIds: string[] = [];

  for (const project of projectReport.projects) {
    if (project.name != projectName) continue;

    projectIds.push(project.id);
  }

  const projectId = projectIds[0];
  const isProjectMissing = projectId == null;

  if (isProjectMissing) throw new Error(`No project ${projectName}.`);

  const hasSeveralProjects = projectIds.length > 1;

  if (hasSeveralProjects) {
    throw new Error(`Several projects are named ${projectName}.`);
  }

  return projectId;
}

// ChatGPT returns at most 100 conversations per request.
// A full page means later conversations are still unloaded, because the reported total grows by about one page.
async function listHistory(page: ChromeTab): Promise<ListedConversation[]> {
  const conversations: ListedConversation[] = [];
  const seenIds = new Set<string>();
  let offset = 0;
  let pagesRead = 0;
  let pageCount = 0;
  let apiPath = "";

  while (pagesRead < historyPageCap) {
    apiPath =
      `/backend-api/conversations?offset=${offset}` +
      `&limit=${historyPageSize}&order=updated`;

    const http = await getChatGpt(page, apiPath);
    const httpKind = pickHttpKind(http.status);

    if (httpKind == "rate-limited") {
      throw new Error("ChatGPT rate-limited the conversation list (HTTP 429).");
    }

    if (httpKind != "ok") {
      throw new Error(
        `ChatGPT conversation list failed with HTTP ${http.status}.`,
      );
    }

    const historyPage = pickHistoryPage(http.bodyText);

    for (const conversation of historyPage.conversations) {
      if (seenIds.has(conversation.id)) continue;

      seenIds.add(conversation.id);
      conversations.push(conversation);
    }

    pagesRead += 1;
    pageCount = historyPage.pageCount;
    offset += pageCount;

    const isLastPage = pageCount < historyPageSize;

    if (isLastPage) return conversations;

    await setTimeout(historyPauseMilliseconds);
  }

  throw new Error(
    `ChatGPT conversation history had more than ${historyPageCap} pages.`,
  );
}

function pickHistoryConversation(
  conversation: ListedConversation,
): HistoryConversation {
  return {
    id: conversation.id,
    title: conversation.title,
    href: conversation.href,
  };
}

function requireConversationId(conversationId: string): string {
  const trimmed = conversationId.trim();
  const isIdBlank = trimmed.length == 0;

  if (isIdBlank) throw new Error("Pass a conversation id.");

  return trimmed;
}

function getConversationApiPath(conversationId: string): string {
  return `/backend-api/conversation/${encodeURIComponent(conversationId)}`;
}

function requireConversationHttp(
  conversationHttp: { status: number },
  action: string,
  conversationId: string,
): void {
  const isMissing = conversationHttp.status == 404;

  if (isMissing) throw new Error(`No conversation ${conversationId}.`);

  const httpKind = pickHttpKind(conversationHttp.status);

  if (httpKind == "rate-limited") {
    throw new Error(`ChatGPT rate-limited the chat ${action} (HTTP 429).`);
  }

  if (httpKind != "ok") {
    throw new Error(
      `ChatGPT chat ${action} failed with HTTP ${conversationHttp.status}.`,
    );
  }
}

function pickHistoryPage(httpMessage: string): {
  conversations: ListedConversation[];
  pageCount: number;
} {
  const conversationListFields = parseMessageFields(
    httpMessage,
    "ChatGPT conversation list",
  );
  const listedConversations = conversationListFields["items"];
  const conversations: ListedConversation[] = [];
  let pageCount = 0;

  if (Array.isArray(listedConversations) == false) {
    throw new Error("ChatGPT conversation list did not include items.");
  }

  for (const listedConversation of listedConversations) {
    pageCount += 1;

    const conversation = pickListedConversation(listedConversation);

    if (conversation == null) continue;

    conversations.push(conversation);
  }

  return { conversations, pageCount };
}

function pickListedConversation(
  listedConversation: unknown,
): ListedConversation | undefined {
  if (typeof listedConversation != "object" || listedConversation == null) {
    return undefined;
  }

  const id = pickStringField(Reflect.get(listedConversation, "id"));

  if (id == null) return undefined;

  const isIdBlank = id.length == 0;

  if (isIdBlank) return undefined;

  const title = pickStringField(Reflect.get(listedConversation, "title")) ?? "";
  const templateId = pickStringField(
    Reflect.get(listedConversation, "conversation_template_id"),
  );
  let inProject = false;

  // A project template id starts with g-p-. A missing id is still loose.
  const isFiled = templateId?.startsWith("g-p-") == true;

  if (isFiled) inProject = true;

  return {
    id,
    title,
    href: `${chatgptOrigin}/c/${encodeURIComponent(id)}`,
    inProject,
  };
}

function pickTitle(httpMessage: string): string {
  const conversationFields = parseMessageFields(httpMessage, "ChatGPT chat");
  const title = pickStringField(conversationFields["title"]);

  if (title == null) return "";

  return title;
}

function isArchived(httpMessage: string): boolean {
  const conversationFields = parseMessageFields(httpMessage, "ChatGPT chat");

  // Strict, so only a real true counts, not "1" or 1.
  return conversationFields["is_archived"] === true;
}

function pickTemplateId(httpMessage: string): string {
  const conversationFields = parseMessageFields(httpMessage, "ChatGPT chat");
  const templateId = pickStringField(
    conversationFields["conversation_template_id"],
  );

  if (templateId == null) return "";

  return templateId;
}
