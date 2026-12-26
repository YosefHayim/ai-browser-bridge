// Drives Claude Design at claude.ai/design from one signed-in tab.
// Projects, files, and sharing go through Design's own service. The composer and model menu use the page controls.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { findPathInsideFolder } from "@/common/folder-path.ts";

const DESIGN_LABEL = "Design";
const DESIGN_HOME_URL = "https://claude.ai/design";
const HOME_COMPOSER = '[data-testid="home-composer-input"]';
const HOME_SEND = '[data-testid="home-composer-send"]';
const CHAT_COMPOSER = '[data-testid="chat-composer-input"]';
const CHAT_SEND = '[data-testid="chat-send-button"]';
const STOP_CONTROL = '[data-testid="pill-stop-button"]';
const MODEL_CONTROL = '[data-testid="model-selector-button"]';
const MODEL_TITLE_CONTROL = 'button[title="Change model"]';
const CONFIRM_CONTROL = '[data-testid="confirm-dialog-confirm"]';
const CHAT_HISTORY = '[data-testid="nav-chat-history"]';
const IMPORT_BUTTON = '[data-testid="composer-import-button"]';
const ATTACH_FILE_BUTTON = '[role="menu"] button:has-text("Attach file")';
const ATTACH_BUTTON = 'button[aria-label^="Attach"]';
const DESIGN_FILE_FIELD = 'input[type="file"]';
const DESIGN_COMPOSER_WAIT_MILLISECONDS = 3_000;
const DESIGN_COMPOSER_POLL_MILLISECONDS = 200;
export const DESIGN_TURN_WAIT_MILLISECONDS = 60_000;
const DESIGN_TURN_POLL_MILLISECONDS = 200;
const DESIGN_TURN_GRACE_MILLISECONDS = 600;
const DESIGN_PROJECT_URL_WAIT_MILLISECONDS = 10_000;
const PROJECT_LIST_LIMIT = 100;
const DESIGN_SYSTEM_LIMIT = 200;
const MAX_LIST_PAGES = 50;
const MAX_FILE_PAGES = 50;
const FILE_LIST_DEPTH = 32;
const MESSAGE_LIMIT = 20;
const BASE64_ENCODING = "base64";

const DESIGN_TEMPLATES = [
  "Blank",
  "Mobile app design",
  "Slides",
  "Document",
  "Wireframe",
  "Animation",
  "UI mockups",
  "Résumé",
  "3D object",
  "Research",
  "HTML email",
  "Color + type pairing",
  "Diagram",
  "Flier",
] as const;

const HOME_COMMANDS = [
  "projects",
  "catalog",
  "model",
  "create",
  "open",
] as const;

const PROJECT_COMMANDS = [
  ...HOME_COMMANDS,
  "read",
  "send",
  "new-conversation",
  "rename-conversation",
  "files",
  "put",
  "rm",
  "download",
  "export",
  "share",
  "rename",
  "duplicate",
  "favorite",
  "use-design-systems",
  "delete",
] as const;

const MANUAL_STEPS = [
  "Publish as artifact",
  "Send to Claude Code",
  "PNG, video, PDF and PowerPoint export",
  "Partner app exports (Connect)",
  "Comments",
  "Version restore",
] as const;

const MIME_BY_EXTENSION: Record<string, string> = {
  ".css": "text/css",
  ".csv": "text/csv",
  ".gif": "image/gif",
  ".htm": "text/html",
  ".html": "text/html",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript",
  ".json": "application/json",
  ".md": "text/markdown",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
  ".webp": "image/webp",
};

export type DesignPageKind = "home" | "project" | "other";

export interface DesignPlace {
  pageKind: DesignPageKind;
  url: string;
  projectId: string | null;
  projectTitle: string | null;
}

export interface DesignStatus {
  place: DesignPlace;
  model: string | null;
  busy: boolean;
  availableCommands: readonly string[];
  manual: readonly string[];
}

export type DesignProjectKind = "projects" | "design-systems";

export type DesignShareAccess = "private" | "workspace";

export type DesignSharePermission = "view" | "comment" | "edit";

export interface DesignSharing {
  access: DesignShareAccess;
  permission: DesignSharePermission | null;
}

export interface DesignProjectMarks {
  viewedAt: string | null;
  favorite: boolean;
  owned: boolean;
  sharing: DesignSharing | null;
}

export interface DesignProject {
  id: string;
  name: string;
  kind: DesignProjectKind;
  url: string;
  marks: DesignProjectMarks;
}

export interface DesignModel {
  id: string;
  label: string;
  description: string | null;
  efforts: readonly string[];
  isDefault: boolean;
}

export interface DesignSystemChoice {
  id: string;
  name: string;
  isOrgDefault: boolean;
}

export interface DesignCatalog {
  templates: readonly string[];
  models: readonly DesignModel[];
  designSystems: readonly DesignSystemChoice[];
}

export interface DesignConversationMarks {
  lastOpened: string | null;
  active: boolean;
  open: boolean;
}

export interface DesignConversation {
  id: string;
  title: string;
  messageCount: number;
  marks: DesignConversationMarks;
}

export interface DesignMessage {
  id: string | null;
  role: string;
  kind: string | null;
  messageCopy: string | null;
  sentAt: string | null;
}

export interface DesignConversationRead {
  projectId: string;
  conversations: readonly DesignConversation[];
  conversation: DesignConversation;
  messages: readonly DesignMessage[];
}

export interface DesignFile {
  path: string;
  kind: string;
  size: number | null;
  mimeType: string | null;
  updatedAt: string | null;
}

export interface DesignStoredFile {
  path: string;
  version: string | null;
}

export interface DesignRemovedFile {
  path: string;
  deleted: number;
}

export interface DesignOpenedProject {
  projectId: string;
  url: string;
}

export interface DesignSentMessage {
  projectId: string;
  message: string;
  replyCopy?: string;
}

export interface DesignTurnRequest {
  conversationId?: string;
  filePaths?: readonly string[];
  waitMilliseconds?: number;
}

export interface DesignProjectRequest {
  template?: string;
  filePaths?: readonly string[];
  waitMilliseconds?: number;
}

export interface DesignShareLink {
  url: string;
  access: DesignShareAccess;
  permission: DesignSharePermission;
}

interface DesignServiceCall {
  methodName: string;
  callMessage: string;
  organizationUuid: string;
}

interface DesignServiceReply {
  status: number;
  serviceMessage: string;
}

interface DesignZipCall {
  projectId: string;
  organizationUuid: string;
}

interface DesignZipReply {
  status: number;
  fileBase64: string;
}

interface DesignShareWire {
  scope: string;
  linkPermission: string;
}

interface DesignDocumentLoad {
  documentFields: Record<string, unknown>;
  version: string | null;
  encodedDocument: string | null;
}

export class ClaudeDesign {
  readonly label = DESIGN_LABEL;
  readonly homeUrl = DESIGN_HOME_URL;

  async getStatus(page: ChromeTab): Promise<DesignStatus> {
    const pageUrl = page.url();
    const pageKind = pickDesignPageKind(pageUrl);
    const projectId = pickProjectId(pageUrl);
    const isDesignPage = pageKind == "home" || pageKind == "project";

    if (isDesignPage) {
      const hasComposer = await waitForDesignComposer(page);

      if (hasComposer == false) {
        throw new Error(
          `${DESIGN_LABEL}: no composer at ${pageUrl} — sign in at claude.ai in the bridge Chrome.`,
        );
      }
    }

    let projectTitle: string | null = null;
    let model: string | null = null;

    if (isDesignPage) {
      const titleWords = (await page.evaluate(getDesignProjectTitle)).trim();
      const modelWords = (await page.evaluate(getDesignModelLabel)).trim();

      if (titleWords.length > 0) {
        projectTitle = titleWords;
      }

      if (modelWords.length > 0) {
        model = modelWords;
      }
    }

    const stopCount = await page.count(STOP_CONTROL);
    let availableCommands: readonly string[] = HOME_COMMANDS;

    if (pageKind == "project") {
      availableCommands = PROJECT_COMMANDS;
    }

    return {
      place: { pageKind, url: pageUrl, projectId, projectTitle },
      model,
      busy: stopCount > 0,
      availableCommands,
      manual: MANUAL_STEPS,
    };
  }

  async listProjects(
    page: ChromeTab,
    query?: string,
  ): Promise<DesignProject[]> {
    let projectQuery: string | null = null;

    if (query != null) {
      projectQuery = query;
    }

    return await listProjectsByKind(
      page,
      "projects",
      projectQuery,
      PROJECT_LIST_LIMIT,
    );
  }

  async getCatalog(page: ChromeTab): Promise<DesignCatalog> {
    const models = await listDesignModels(page);
    const designSystems = await listDesignSystems(page);

    return { templates: DESIGN_TEMPLATES, models, designSystems };
  }

  async chooseModel(
    page: ChromeTab,
    modelName: string,
    effort?: string,
  ): Promise<string> {
    const wanted = await getPresetLabel(page, modelName);

    await requireModelMenu(page);
    await requireModelPick(page, wanted);
    await confirmModelSwitch(page);

    if (effort != null && effort.length > 0) {
      await pickEffort(page, effort);
    }

    const shownModel = (await page.evaluate(getDesignModelLabel)).trim();

    if (shownModel.length == 0) {
      return wanted;
    }

    return shownModel;
  }

  async openProject(
    page: ChromeTab,
    projectId: string,
  ): Promise<DesignOpenedProject> {
    const projectUrl = getDesignProjectUrl(projectId);

    await page.goto(projectUrl);

    const hasComposer = await waitForDesignComposer(page);

    if (hasComposer == false) {
      throw new Error(`${DESIGN_LABEL}: the project composer was not found.`);
    }

    return { projectId, url: page.url() };
  }

  async createProject(
    page: ChromeTab,
    projectName: string,
    prompt?: string,
    request?: DesignProjectRequest,
  ): Promise<DesignProject> {
    if (prompt == null || prompt.length == 0) {
      const hasTemplate =
        request?.template != null && request.template.length > 0;

      if (hasTemplate) {
        throw new Error(
          `${DESIGN_LABEL}: a template needs a prompt — templates start a first turn.`,
        );
      }

      return await createBlankProject(page, projectName);
    }

    return await createProjectFromPrompt(page, projectName, prompt, request);
  }

  async sendMessage(
    page: ChromeTab,
    projectId: string,
    message: string,
    request?: DesignTurnRequest,
  ): Promise<DesignSentMessage> {
    await openProjectPage(page, projectId);

    const hasComposer = await waitForDesignComposer(page);

    if (hasComposer == false) {
      throw new Error(`${DESIGN_LABEL}: the project composer was not found.`);
    }

    const conversationId = request?.conversationId;

    if (conversationId != null && conversationId.length > 0) {
      await this.openConversation(page, projectId, conversationId);
    }

    await assertProjectIdle(page, projectId);
    await attachDesignFiles(page, request?.filePaths);

    const before = await getProjectDocument(page, projectId);
    const earlierCount = countChatMessages(
      before.documentFields,
      conversationId ?? null,
    );
    const didFill = await page.fill([CHAT_COMPOSER], message);

    if (didFill == false) {
      throw new Error(`${DESIGN_LABEL}: the project composer was not found.`);
    }

    const didSend = await page.clickFirst([CHAT_SEND]);

    if (didSend == false) {
      throw new Error(`${DESIGN_LABEL}: the send control was not found.`);
    }

    const sent: DesignSentMessage = { projectId, message };
    const waitMilliseconds = request?.waitMilliseconds ?? 0;

    if (waitMilliseconds <= 0) {
      return sent;
    }

    const replyCopy = await waitForDesignReply(
      page,
      projectId,
      conversationId ?? null,
      earlierCount,
      waitMilliseconds,
    );

    if (replyCopy != null) {
      sent.replyCopy = replyCopy;
    }

    return sent;
  }

  async startConversation(page: ChromeTab, projectId: string): Promise<string> {
    await openProjectPage(page, projectId);

    const hasComposer = await waitForDesignComposer(page);

    if (hasComposer == false) {
      throw new Error(`${DESIGN_LABEL}: the project composer was not found.`);
    }

    await assertProjectIdle(page, projectId);

    const before = await getProjectDocument(page, projectId);
    const knownIds = listConversationIds(before.documentFields);
    const openedHistory = await page.clickFirst([CHAT_HISTORY]);

    if (openedHistory == false) {
      throw new Error(`${DESIGN_LABEL}: the conversation list was not found.`);
    }

    const started = await page.clickText("New chat");

    if (started == false) {
      throw new Error(`${DESIGN_LABEL}: New chat was not found.`);
    }

    const deadline = Date.now() + DESIGN_COMPOSER_WAIT_MILLISECONDS;

    while (Date.now() < deadline) {
      await setTimeout(DESIGN_COMPOSER_POLL_MILLISECONDS);

      const loaded = await getProjectDocument(page, projectId);
      const createdId = findNewConversationId(loaded.documentFields, knownIds);

      if (createdId != null) {
        return createdId;
      }
    }

    throw new Error(
      `${DESIGN_LABEL}: the new conversation in ${projectId} was not saved in time.`,
    );
  }

  async openConversation(
    page: ChromeTab,
    projectId: string,
    conversationId: string,
  ): Promise<void> {
    await assertProjectIdle(page, projectId);

    const loaded = await getProjectDocument(page, projectId);
    const didChange = activateChat(
      loaded.documentFields,
      projectId,
      conversationId,
    );

    if (didChange == false) {
      return;
    }

    await saveDesignDocument(page, projectId, loaded);
    await reloadOpenProject(page, projectId);
  }

  async setDesignSystems(
    page: ChromeTab,
    projectId: string,
    designSystemIds: readonly string[],
  ): Promise<string[]> {
    const designSystems: Array<{ dsProjectId: string }> = [];

    for (const designSystemId of designSystemIds) {
      designSystems.push({ dsProjectId: designSystemId });
    }

    const reply = await postDesign(page, "UpdateProjectDesignSystems", {
      projectId,
      designSystems,
    });
    const listed = reply["designSystems"];
    const savedIds: string[] = [];

    if (Array.isArray(listed) == false) {
      return savedIds;
    }

    for (const designSystem of listed) {
      if (isPlainObject(designSystem) == false) {
        continue;
      }

      const savedId = pickStringField(designSystem["dsProjectId"]);

      if (savedId != null && savedId.length > 0) {
        savedIds.push(savedId);
      }
    }

    return savedIds;
  }

  async getConversation(
    page: ChromeTab,
    projectId: string,
    conversationId?: string,
  ): Promise<DesignConversationRead> {
    let requestedConversationId: string | null = null;

    if (conversationId != null && conversationId.length > 0) {
      requestedConversationId = conversationId;
    }

    const loaded = await getProjectDocument(page, projectId);
    const conversations = listConversations(loaded.documentFields);
    const chatFields = findChat(loaded.documentFields, requestedConversationId);

    if (chatFields == null) {
      throw new Error(
        `${DESIGN_LABEL} project ${projectId} has no such conversation.`,
      );
    }

    const conversation = pickConversation(
      chatFields,
      pickActiveChatId(loaded.documentFields),
      isOpenChat(loaded.documentFields, pickStringField(chatFields["id"])),
    );

    if (conversation == null) {
      throw new Error(
        `${DESIGN_LABEL} project ${projectId} has no such conversation.`,
      );
    }

    return {
      projectId,
      conversations,
      conversation,
      messages: listLastMessages(listMessages(chatFields), MESSAGE_LIMIT),
    };
  }

  async renameConversation(
    page: ChromeTab,
    projectId: string,
    conversationId: string,
    nextTitle: string,
  ): Promise<void> {
    await assertProjectIdle(page, projectId);

    const loaded = await getProjectDocument(page, projectId);

    if (loaded.encodedDocument == null) {
      throw new Error(
        `${DESIGN_LABEL} project ${projectId} has no conversations yet.`,
      );
    }

    renameChat(loaded.documentFields, projectId, conversationId, nextTitle);
    await saveDesignDocument(page, projectId, loaded);
    await reloadOpenProject(page, projectId);
  }

  async renameProject(
    page: ChromeTab,
    projectId: string,
    nextName: string,
  ): Promise<void> {
    await postDesign(page, "UpdateProject", {
      projectId,
      name: nextName,
    });
  }

  async duplicateProject(page: ChromeTab, projectId: string): Promise<string> {
    const duplicated = await postDesign(page, "DuplicateProject", {
      projectId,
    });
    const copyId = pickStringField(duplicated["projectId"]);

    if (copyId == null || copyId.length == 0) {
      throw new Error(
        `${DESIGN_LABEL} DuplicateProject: unexpected reply shape (no project).`,
      );
    }

    return copyId;
  }

  async starProject(
    page: ChromeTab,
    projectId: string,
    favorite?: boolean,
  ): Promise<void> {
    let isFavorite = true;

    if (favorite == false) {
      isFavorite = false;
    }

    await postDesign(page, "SetProjectFavorite", {
      projectId,
      favorite: isFavorite,
    });
  }

  async deleteProject(page: ChromeTab, projectId: string): Promise<void> {
    await postDesign(page, "DeleteProject", { projectId });
  }

  async listFiles(page: ChromeTab, projectId: string): Promise<DesignFile[]> {
    return await listStoredFiles(page, projectId);
  }

  async putFiles(
    page: ChromeTab,
    projectId: string,
    filePaths: readonly string[],
  ): Promise<DesignStoredFile[]> {
    await openProjectPage(page, projectId);
    await assertProjectIdle(page, projectId);

    const uploads: Record<string, unknown>[] = [];

    for (const filePath of filePaths) {
      const fileBytes = await readFile(filePath);
      const projectPath = basename(filePath);

      uploads.push({
        path: projectPath,
        // WriteFiles names the file bytes field data.
        data: fileBytes.toString(BASE64_ENCODING),
        mimeType: pickMimeType(projectPath),
        encoding: BASE64_ENCODING,
      });
    }

    const reply = await postDesign(page, "WriteFiles", {
      projectId,
      files: uploads,
      deduplicate: false,
    });

    return pickStoredFiles(reply);
  }

  async deleteFiles(
    page: ChromeTab,
    projectId: string,
    filePaths: readonly string[],
  ): Promise<DesignRemovedFile[]> {
    await openProjectPage(page, projectId);
    await assertProjectIdle(page, projectId);

    const removed: DesignRemovedFile[] = [];

    for (const projectPath of filePaths) {
      const reply = await postDesign(page, "DeleteFile", {
        projectId,
        path: projectPath,
      });
      const deletedField = reply["deleted"];
      let deleted = 0;

      // Connect JSON omits a zero deleted count.
      if (typeof deletedField == "number" && Number.isFinite(deletedField)) {
        deleted = deletedField;
      }

      removed.push({ path: projectPath, deleted });
    }

    return removed;
  }

  async downloadFiles(
    page: ChromeTab,
    projectId: string,
    directory: string,
    filePaths?: readonly string[],
  ): Promise<string[]> {
    let requestedPaths: readonly string[] | null = null;

    if (filePaths != null && filePaths.length > 0) {
      requestedPaths = filePaths;
    }

    if (requestedPaths != null) {
      for (const projectPath of requestedPaths) {
        joinDownloadPath(directory, projectPath);
      }
    }

    let downloadPaths = requestedPaths;

    if (downloadPaths == null) {
      const files = await listStoredFiles(page, projectId);
      const storedPaths: string[] = [];

      for (const file of files) {
        if (file.kind != "file") {
          continue;
        }

        storedPaths.push(file.path);
      }

      downloadPaths = storedPaths;
    }

    const written: string[] = [];

    for (const projectPath of downloadPaths) {
      const target = joinDownloadPath(directory, projectPath);
      const reply = await postDesign(page, "GetFile", {
        projectId,
        path: projectPath,
        // GetFile names this flag raw so the bytes come back as base64.
        raw: true,
      });
      const fileBase64 = pickStringField(reply["content"]);

      if (fileBase64 == null) {
        throw new Error(
          `${DESIGN_LABEL} GetFile: unexpected reply shape (no file).`,
        );
      }

      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, Buffer.from(fileBase64, BASE64_ENCODING));
      written.push(target);
    }

    return written;
  }

  async downloadZip(
    page: ChromeTab,
    projectId: string,
    directory: string,
  ): Promise<string> {
    const pageUrl = page.url();

    if (isClaudeHost(pageUrl) == false) {
      await page.goto(DESIGN_HOME_URL);
    }

    const organizationUuid = await page.evaluate(getDesignOrganization);

    if (organizationUuid.length == 0) {
      throw new Error(
        `${DESIGN_LABEL}: no active organization — sign in at claude.ai in the bridge Chrome.`,
      );
    }

    const zipReply = await page.evaluate(downloadDesignZip, {
      projectId,
      organizationUuid,
    });
    const isZipFailure = zipReply.status < 200 || zipReply.status >= 300;

    if (isZipFailure) {
      throw new Error(
        `${DESIGN_LABEL} zip download failed (${zipReply.status}).`,
      );
    }

    const destinationFolder = resolve(directory);
    const archivePath = join(destinationFolder, `${basename(projectId)}.zip`);

    await mkdir(destinationFolder, { recursive: true });
    await writeFile(
      archivePath,
      Buffer.from(zipReply.fileBase64, BASE64_ENCODING),
    );

    return archivePath;
  }

  async shareProject(
    page: ChromeTab,
    projectId: string,
    access: string,
    permission: string,
  ): Promise<DesignShareLink> {
    const shareAccess = requireShareAccess(access);
    const sharePermission = requireSharePermission(permission);
    const wire = shareWire(shareAccess, sharePermission);
    const reply = await postDesign(page, "UpdateSharing", {
      projectId,
      scope: wire.scope,
      linkPermission: wire.linkPermission,
    });
    const sharingField = reply["sharing"];
    let reportedAccess = shareAccess;
    let reportedPermission = sharePermission;

    if (isPlainObject(sharingField)) {
      const sharing = pickSharing(sharingField);

      reportedAccess = sharing.access;

      if (sharing.permission != null) {
        reportedPermission = sharing.permission;
      }
    }

    return {
      url: getDesignProjectUrl(projectId),
      access: reportedAccess,
      permission: reportedPermission,
    };
  }
}

export const design = new ClaudeDesign();

function getDesignOrganization(): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  // document.cookie can see lastActiveOrg only when the page itself can read that cookie.
  const cookieHeader = document.cookie;
  const cookieParts = cookieHeader.split(";");
  let organizationUuid = "";
  let organizationCookie = "";

  for (const cookiePart of cookieParts) {
    const trimmedPart = cookiePart.trim();
    const separatorIndex = trimmedPart.indexOf("=");

    if (separatorIndex <= 0) {
      continue;
    }

    const cookieName = trimmedPart.slice(0, separatorIndex);

    if (cookieName != "lastActiveOrg") {
      continue;
    }

    organizationCookie = trimmedPart.slice(separatorIndex + 1);

    try {
      organizationUuid = decodeURIComponent(organizationCookie);
    } catch (error) {
      const isUriError = error instanceof URIError;

      if (isUriError == false) {
        throw error;
      }

      organizationUuid = organizationCookie;
    }
  }

  return organizationUuid;
}

async function postDesignService(
  call: DesignServiceCall,
): Promise<DesignServiceReply> {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const servicePath = `/design/anthropic.omelette.api.v1alpha.OmeletteService/${call.methodName}`;
  const reply = await fetch(servicePath, {
    method: "POST",
    credentials: "include",
    headers: {
      "content-type": "application/json",
      "connect-protocol-version": "1",
      "x-organization-uuid": call.organizationUuid,
    },
    body: call.callMessage,
  });
  const serviceMessage = await reply.text();

  return { status: reply.status, serviceMessage };
}

async function downloadDesignZip(call: DesignZipCall): Promise<DesignZipReply> {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const encodedProjectId = encodeURIComponent(call.projectId);
  const zipUrl = `https://claude.ai/design/v1/design/projects/${encodedProjectId}/download`;
  const reply = await fetch(zipUrl, {
    credentials: "include",
    headers: { "x-organization-uuid": call.organizationUuid },
  });
  const fileBytes = new Uint8Array(await reply.arrayBuffer());
  let binaryCharacters = "";
  let byteIndex = 0;

  while (byteIndex < fileBytes.length) {
    const fileByte = fileBytes[byteIndex] ?? 0;

    binaryCharacters += String.fromCharCode(fileByte);
    byteIndex += 1;
  }

  return { status: reply.status, fileBase64: btoa(binaryCharacters) };
}

function getDesignProjectTitle(): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const titleNode = document.querySelector('[data-testid="project-title"]');

  if (titleNode == null) {
    return "";
  }

  return (titleNode.textContent ?? "").trim();
}

function getDesignModelLabel(): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  let labelNode = document.querySelector('button[title="Change model"]');
  let shownWords = "";
  let compact = "";
  let line = "";
  let modelName = "";
  let nameStart = 0;
  const lines: string[] = [];

  if (labelNode == null) {
    labelNode = document.querySelector('[data-testid="model-selector-button"]');
  }

  if (labelNode == null) {
    const buttons = document.querySelectorAll("button");

    for (const button of buttons) {
      shownWords = button.textContent ?? "";

      if (shownWords.trim().length == 0) {
        shownWords = button.getAttribute("aria-label") ?? "";
      }

      compact = "";

      for (const character of shownWords) {
        const isSpace = " \n\r\t".includes(character);

        if (isSpace) {
          continue;
        }

        compact += character;
      }

      const isModelButton =
        compact.slice(0, 5).toLowerCase() == "model" && compact.length > 5;

      if (isModelButton == false) {
        continue;
      }

      labelNode = button;
      break;
    }
  }

  if (labelNode == null) {
    return "";
  }

  const spacedWords = labelNode.textContent ?? "";

  for (const character of spacedWords) {
    const isLineBreak = character == "\n" || character == "\r";

    if (isLineBreak) {
      const trimmedLine = line.trim();

      if (trimmedLine.length > 0) {
        lines.push(trimmedLine);
      }

      line = "";
      continue;
    }

    line += character;
  }

  const lastLine = line.trim();

  if (lastLine.length > 0) {
    lines.push(lastLine);
  }

  const openingLine = lines[0];

  if (openingLine != null && openingLine.toLowerCase() == "model") {
    lines.shift();
  }

  modelName = lines.join(" · ");

  if (modelName.slice(0, 5).toLowerCase() != "model") {
    return modelName;
  }

  nameStart = 5;

  while (nameStart < modelName.length) {
    const mark = modelName[nameStart];
    const isSeparator = mark == " " || mark == "·" || mark == "\t";

    if (isSeparator == false) {
      break;
    }

    nameStart += 1;
  }

  return modelName.slice(nameStart);
}

function listDesignMenuLabels(): string[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const labels: string[] = [];
  const menuNodes = document.querySelectorAll(
    '[role="menu"] [role^="menuitem"]',
  );
  let firstLine = "";

  for (const menuNode of menuNodes) {
    const spacedWords = menuNode.textContent ?? "";

    firstLine = "";

    for (const character of spacedWords) {
      if (character == "\n" || character == "\r") {
        break;
      }

      firstLine += character;
    }

    const trimmedLine = firstLine.trim();

    if (trimmedLine.length == 0) {
      continue;
    }

    labels.push(trimmedLine);
  }

  return labels;
}

function getDesignProjectUrl(projectId: string): string {
  return `https://claude.ai/design/p/${encodeURIComponent(projectId)}`;
}

function isClaudeHost(pageUrl: string): boolean {
  if (URL.canParse(pageUrl) == false) {
    return false;
  }

  return new URL(pageUrl).hostname == "claude.ai";
}

function pickProjectId(pageUrl: string): string | null {
  if (URL.canParse(pageUrl) == false) {
    return null;
  }

  const parsedUrl = new URL(pageUrl);

  if (parsedUrl.hostname != "claude.ai") {
    return null;
  }

  // A project URL looks like https://claude.ai/design/p/abc-123.
  const projectPrefix = "/design/p/";
  const isProjectPath = parsedUrl.pathname.startsWith(projectPrefix);

  if (isProjectPath == false) {
    return null;
  }

  const pathAfterPrefix = parsedUrl.pathname.slice(projectPrefix.length);
  const projectId = pathAfterPrefix.split("/")[0];

  if (projectId == null || projectId.length == 0) {
    return null;
  }

  return projectId;
}

function pickDesignPageKind(pageUrl: string): DesignPageKind {
  if (isClaudeHost(pageUrl) == false) {
    return "other";
  }

  if (pickProjectId(pageUrl) != null) {
    return "project";
  }

  const pathname = new URL(pageUrl).pathname;
  const isDesignPath = pathname == "/design" || pathname.startsWith("/design/");

  if (isDesignPath) {
    return "home";
  }

  return "other";
}

function isPlainObject(
  candidate: unknown,
): candidate is Record<string, unknown> {
  return (
    typeof candidate == "object" &&
    candidate != null &&
    Array.isArray(candidate) == false
  );
}

function pickStringField(field: unknown): string | null {
  if (typeof field != "string") {
    return null;
  }

  return field;
}

function pickBooleanField(field: unknown): boolean | null {
  if (typeof field != "boolean") {
    return null;
  }

  return field;
}

function pickServiceFailure(
  methodName: string,
  status: number,
  serviceMessage: string,
): Error {
  if (status == 401 || status == 403) {
    return new Error(
      `${DESIGN_LABEL} ${methodName}: not signed in (${status}) — sign in at claude.ai in the bridge Chrome.`,
    );
  }

  let failureMessage = serviceMessage.slice(0, 200);

  try {
    const decoded: unknown = JSON.parse(serviceMessage);

    if (isPlainObject(decoded)) {
      const connectMessage = pickStringField(decoded["message"]);

      if (connectMessage != null && connectMessage.length > 0) {
        failureMessage = connectMessage;
      }
    }
  } catch (error) {
    const isSyntaxError = error instanceof SyntaxError;

    if (isSyntaxError == false) {
      throw error;
    }
  }

  return new Error(
    `${DESIGN_LABEL} ${methodName} failed (${status}): ${failureMessage}`,
  );
}

async function postDesign(
  page: ChromeTab,
  methodName: string,
  callFields: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const pageUrl = page.url();

  if (isClaudeHost(pageUrl) == false) {
    await page.goto(DESIGN_HOME_URL);
  }

  const organizationUuid = await page.evaluate(getDesignOrganization);

  if (organizationUuid.length == 0) {
    throw new Error(
      `${DESIGN_LABEL}: no active organization — sign in at claude.ai in the bridge Chrome.`,
    );
  }

  const callMessage = JSON.stringify(callFields);
  const serviceReply = await page.evaluate(postDesignService, {
    methodName,
    callMessage,
    organizationUuid,
  });
  const isFailure = serviceReply.status < 200 || serviceReply.status >= 300;

  if (isFailure) {
    throw pickServiceFailure(
      methodName,
      serviceReply.status,
      serviceReply.serviceMessage,
    );
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(serviceReply.serviceMessage);
  } catch (error) {
    const isSyntaxError = error instanceof SyntaxError;

    if (isSyntaxError == false) {
      throw error;
    }

    throw new Error(
      `${DESIGN_LABEL} ${methodName}: unexpected reply shape (not JSON).`,
    );
  }

  if (isPlainObject(parsed) == false) {
    throw new Error(
      `${DESIGN_LABEL} ${methodName}: unexpected reply shape (not an object).`,
    );
  }

  return parsed;
}

function pickProjectKind(wireType: string | null): DesignProjectKind {
  if (wireType == "PROJECT_TYPE_DESIGN_SYSTEM") {
    return "design-systems";
  }

  return "projects";
}

function pickSharing(sharingFields: Record<string, unknown>): DesignSharing {
  const scope = pickStringField(sharingFields["scope"]);
  let access: DesignShareAccess = "private";

  if (scope == "SCOPE_ORG") {
    access = "workspace";
  }

  const wirePermission = pickStringField(sharingFields["linkPermission"]);
  let permission: DesignSharePermission | null = null;

  switch (wirePermission) {
    case "LINK_PERMISSION_VIEW":
      permission = "view";
      break;
    case "LINK_PERMISSION_COMMENT":
      permission = "comment";
      break;
    case "LINK_PERMISSION_EDIT":
      permission = "edit";
      break;
    default:
      permission = null;
  }

  return { access, permission };
}

function pickListedProject(
  projectFields: Record<string, unknown>,
): DesignProject {
  const id = pickStringField(projectFields["projectId"]);

  if (id == null || id.length == 0) {
    throw new Error(`${DESIGN_LABEL}: a project reply had no id.`);
  }

  const nameWords = pickStringField(projectFields["name"]);
  let name = "Untitled";

  if (nameWords != null && nameWords.length > 0) {
    name = nameWords;
  }

  const sharingField = projectFields["sharing"];
  let sharing: DesignSharing | null = null;

  if (isPlainObject(sharingField)) {
    sharing = pickSharing(sharingField);
  }

  return {
    id,
    name,
    kind: pickProjectKind(pickStringField(projectFields["type"])),
    url: getDesignProjectUrl(id),
    marks: {
      viewedAt: pickStringField(projectFields["viewedAt"]),
      favorite: pickBooleanField(projectFields["isFavorite"]) == true,
      owned: pickBooleanField(projectFields["isOwned"]) == true,
      sharing,
    },
  };
}

async function listProjectsByKind(
  page: ChromeTab,
  kind: DesignProjectKind,
  query: string | null,
  limit: number,
): Promise<DesignProject[]> {
  const projects: DesignProject[] = [];
  let cursor = "";
  let pageCount = 0;

  while (pageCount < MAX_LIST_PAGES) {
    pageCount += 1;

    const callFields: Record<string, unknown> = { cursor };

    if (query != null) {
      callFields["q"] = query;
    }

    const reply = await postDesign(page, "ListProjects", callFields);
    const listed = reply["items"];

    if (listed != null && Array.isArray(listed) == false) {
      throw new Error(`${DESIGN_LABEL} ListProjects: unexpected reply shape.`);
    }

    if (Array.isArray(listed)) {
      for (const projectWire of listed) {
        if (isPlainObject(projectWire) == false) {
          throw new Error(
            `${DESIGN_LABEL} ListProjects: unexpected reply shape.`,
          );
        }

        const project = pickListedProject(projectWire);

        if (project.kind != kind) {
          continue;
        }

        projects.push(project);

        if (projects.length >= limit) {
          return projects;
        }
      }
    }

    const replyCursor = pickStringField(reply["cursor"]);

    if (replyCursor == null || replyCursor.length == 0) {
      return projects;
    }

    if (replyCursor == cursor) {
      return projects;
    }

    cursor = replyCursor;
  }

  throw new Error(
    `${DESIGN_LABEL} ListProjects had more than ${MAX_LIST_PAGES} pages.`,
  );
}

async function getProject(
  page: ChromeTab,
  projectId: string,
): Promise<DesignProject> {
  const reply = await postDesign(page, "GetProject", { projectId });

  return pickListedProject(reply);
}

function pickEffortNames(presetFields: Record<string, unknown>): string[] {
  const listedEfforts = presetFields["effortOptions"];
  const effortNames: string[] = [];

  if (Array.isArray(listedEfforts) == false) {
    return effortNames;
  }

  for (const effortOption of listedEfforts) {
    if (isPlainObject(effortOption) == false) {
      continue;
    }

    const effortName = pickStringField(effortOption["name"]);

    if (effortName == null || effortName.length == 0) {
      continue;
    }

    effortNames.push(effortName);
  }

  return effortNames;
}

function pickDesignModel(
  presetFields: Record<string, unknown>,
  defaultPresetId: string | null,
): DesignModel | null {
  const id = pickStringField(presetFields["id"]);

  if (id == null || id.length == 0) {
    return null;
  }

  const labelWords = pickStringField(presetFields["label"]);
  let label = id;

  if (labelWords != null && labelWords.length > 0) {
    label = labelWords;
  }

  return {
    id,
    label,
    description: pickStringField(presetFields["description"]),
    efforts: pickEffortNames(presetFields),
    isDefault: id == defaultPresetId,
  };
}

async function listDesignModels(page: ChromeTab): Promise<DesignModel[]> {
  const reply = await postDesign(page, "GetMe", {});
  const listed = reply["modelPresets"];
  const models: DesignModel[] = [];
  const defaultPresetId = pickStringField(reply["defaultModelId"]);

  if (Array.isArray(listed) == false) {
    return models;
  }

  for (const presetWire of listed) {
    if (isPlainObject(presetWire) == false) {
      continue;
    }

    const designModel = pickDesignModel(presetWire, defaultPresetId);

    if (designModel == null) {
      continue;
    }

    models.push(designModel);
  }

  return models;
}

async function listDesignSystems(
  page: ChromeTab,
): Promise<DesignSystemChoice[]> {
  const projects = await listProjectsByKind(
    page,
    "design-systems",
    null,
    DESIGN_SYSTEM_LIMIT,
  );
  const settings = await postDesign(page, "GetOrgSettings", {});
  const defaultDesignSystemId = pickStringField(
    settings["defaultDesignSystemProjectUuid"],
  );
  const designSystems: DesignSystemChoice[] = [];

  for (const project of projects) {
    designSystems.push({
      id: project.id,
      name: project.name,
      isOrgDefault: project.id == defaultDesignSystemId,
    });
  }

  return designSystems;
}

function getPlainDesignLabel(label: string): string {
  // "NFD" splits "é" into "e" plus a separate accent mark.
  const decomposed = label.normalize("NFD").toLowerCase();
  let plainLabel = "";
  let wasPreviousGap = false;

  for (const character of decomposed) {
    // "Résumé" loses its accent and becomes "resume".
    const isAccentMark = character >= "\u0300" && character <= "\u036f";

    if (isAccentMark) {
      continue;
    }

    // "Haiku 4.5" stays "haiku 4.5". Other punctuation becomes a space.
    const isLetter = character >= "a" && character <= "z";
    const isDigit = character >= "0" && character <= "9";
    const isKept = isLetter || isDigit || character == "." || character == "+";

    if (isKept == false) {
      wasPreviousGap = true;
      continue;
    }

    if (wasPreviousGap && plainLabel.length > 0) {
      plainLabel += " ";
    }

    wasPreviousGap = false;
    plainLabel += character;
  }

  return plainLabel;
}

function findDesignLabel(
  query: string,
  labels: readonly string[],
): string | null {
  const wanted = getPlainDesignLabel(query);

  if (wanted.length == 0) {
    return null;
  }

  for (const label of labels) {
    if (getPlainDesignLabel(label) == wanted) {
      return label;
    }
  }

  for (const label of labels) {
    if (getPlainDesignLabel(label).startsWith(wanted)) {
      return label;
    }
  }

  for (const label of labels) {
    if (getPlainDesignLabel(label).includes(wanted)) {
      return label;
    }
  }

  return null;
}

async function getPresetLabel(
  page: ChromeTab,
  modelName: string,
): Promise<string> {
  // A preset id looks like "claude-opus-4-5". The menu shows "Opus 4.5".
  const isPresetId = modelName.toLowerCase().startsWith("claude-");

  if (isPresetId == false) {
    return modelName;
  }

  const models = await listDesignModels(page);
  const foldedName = modelName.toLowerCase();

  for (const designModel of models) {
    if (designModel.id.toLowerCase() == foldedName) {
      return designModel.label;
    }
  }

  return modelName;
}

async function requireModelMenu(page: ChromeTab): Promise<void> {
  await waitForDesignComposer(page);

  const selectorCount = await page.count(MODEL_CONTROL);
  const titleCount = await page.count(MODEL_TITLE_CONTROL);
  const hasKnownControl = selectorCount > 0 || titleCount > 0;

  if (hasKnownControl) {
    const didOpen = await page.clickFirst([MODEL_CONTROL, MODEL_TITLE_CONTROL]);

    if (didOpen) {
      return;
    }
  }

  const didClickModel = await page.evaluate(clickDesignModelControl);

  if (didClickModel == true) {
    return;
  }

  throw new Error(`${DESIGN_LABEL}: the model control was not found.`);
}

function clickDesignModelControl(): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  let words = "";
  let compact = "";

  for (const button of document.querySelectorAll("button")) {
    words = button.textContent ?? "";
    compact = "";

    for (const character of words) {
      const isSpace = " \n\r\t".includes(character);

      if (isSpace) {
        continue;
      }

      compact += character;
    }

    const isModelButton =
      compact.slice(0, 5).toLowerCase() == "model" && compact.length > 5;

    if (isModelButton == false) {
      continue;
    }

    button.click();

    return true;
  }

  return false;
}

async function hasDesignComposer(page: ChromeTab): Promise<boolean> {
  const homeCount = await page.count(HOME_COMPOSER);

  if (homeCount > 0) {
    return true;
  }

  const chatCount = await page.count(CHAT_COMPOSER);

  if (chatCount > 0) {
    return true;
  }

  return false;
}

async function waitForDesignComposer(page: ChromeTab): Promise<boolean> {
  if (await hasDesignComposer(page)) {
    return true;
  }

  const deadline = Date.now() + DESIGN_COMPOSER_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    await setTimeout(DESIGN_COMPOSER_POLL_MILLISECONDS);

    if (await hasDesignComposer(page)) {
      return true;
    }
  }

  return false;
}

async function pickShownLabel(
  page: ChromeTab,
  wanted: string,
): Promise<boolean> {
  const labels = await page.evaluate(listDesignMenuLabels);
  const choosable: string[] = [];

  for (const label of labels) {
    const folded = getPlainDesignLabel(label);

    if (folded == "effort") {
      continue;
    }

    if (folded == "more models") {
      continue;
    }

    choosable.push(label);
  }

  const picked = findDesignLabel(wanted, choosable);

  if (picked == null) {
    return false;
  }

  return await page.clickText(picked);
}

async function requireModelPick(
  page: ChromeTab,
  wanted: string,
): Promise<void> {
  const didPick = await pickShownLabel(page, wanted);

  if (didPick) {
    return;
  }

  const didOpenMore = await page.clickText("More models");

  if (didOpenMore) {
    const didPickMore = await pickShownLabel(page, wanted);

    if (didPickMore) {
      return;
    }
  }

  const labels = await page.evaluate(listDesignMenuLabels);

  throw new Error(
    `${DESIGN_LABEL}: no model matches "${wanted}". Available: ${labels.join(", ")}`,
  );
}

async function confirmModelSwitch(page: ChromeTab): Promise<void> {
  const confirmCount = await page.count(CONFIRM_CONTROL);

  if (confirmCount == 0) {
    return;
  }

  await page.clickFirst([CONFIRM_CONTROL]);
}

async function pickEffort(page: ChromeTab, effort: string): Promise<void> {
  let didOpenEffort = await page.clickText("Effort");

  // Choosing a model closes the menu, so Effort is gone until it opens again.
  if (didOpenEffort == false) {
    await requireModelMenu(page);
    didOpenEffort = await page.clickText("Effort");
  }

  if (didOpenEffort == false) {
    const shownModel = (await page.evaluate(getDesignModelLabel)).trim();

    throw new Error(`${DESIGN_LABEL}: ${shownModel} has no effort levels.`);
  }

  const labels = await page.evaluate(listDesignMenuLabels);
  const picked = findDesignLabel(effort, labels);

  if (picked == null) {
    throw new Error(
      `${DESIGN_LABEL}: no effort matches "${effort}". Available: ${labels.join(", ")}`,
    );
  }

  const didPick = await page.clickText(picked);

  if (didPick == false) {
    throw new Error(
      `${DESIGN_LABEL}: no effort matches "${effort}". Available: ${labels.join(", ")}`,
    );
  }
}

async function openProjectPage(
  page: ChromeTab,
  projectId: string,
): Promise<void> {
  const openProjectId = pickProjectId(page.url());

  if (openProjectId == projectId) {
    return;
  }

  await page.goto(getDesignProjectUrl(projectId));
}

async function assertProjectIdle(
  page: ChromeTab,
  projectId: string,
): Promise<void> {
  // One tab can see only its own stop control, not a turn in another tab.
  const openProjectId = pickProjectId(page.url());

  if (openProjectId != projectId) {
    return;
  }

  const stopCount = await page.count(STOP_CONTROL);

  if (stopCount == 0) {
    return;
  }

  throw new Error(
    `${DESIGN_LABEL} project ${projectId} is running a turn — wait for it to finish and retry.`,
  );
}

async function reloadOpenProject(
  page: ChromeTab,
  projectId: string,
): Promise<void> {
  const openProjectId = pickProjectId(page.url());

  if (openProjectId != projectId) {
    return;
  }

  await page.goto(page.url());
}

async function createBlankProject(
  page: ChromeTab,
  projectName: string,
): Promise<DesignProject> {
  const created = await postDesign(page, "CreateProject", {
    name: projectName,
  });
  const projectId = pickStringField(created["projectId"]);

  if (projectId == null || projectId.length == 0) {
    throw new Error(
      `${DESIGN_LABEL} CreateProject: unexpected reply shape (no project).`,
    );
  }

  return await getProject(page, projectId);
}

async function createProjectFromPrompt(
  page: ChromeTab,
  projectName: string,
  prompt: string,
  request?: DesignProjectRequest,
): Promise<DesignProject> {
  await page.goto(DESIGN_HOME_URL);

  const hasComposer = await waitForDesignComposer(page);

  if (hasComposer == false) {
    throw new Error(`${DESIGN_LABEL}: the home composer was not found.`);
  }

  const template = request?.template;

  if (template != null && template.length > 0) {
    await chooseDesignTemplate(page, template);
  }

  await attachDesignFiles(page, request?.filePaths);

  const didFill = await page.fill([HOME_COMPOSER], prompt);

  if (didFill == false) {
    throw new Error(`${DESIGN_LABEL}: the home composer was not found.`);
  }

  const didSend = await page.clickFirst([HOME_SEND]);

  if (didSend == false) {
    throw new Error(`${DESIGN_LABEL}: the home send control was not found.`);
  }

  const projectId = await waitForDesignProjectId(page);

  if (projectId == null) {
    throw new Error(`${DESIGN_LABEL}: the new project did not open.`);
  }

  const waitMilliseconds = request?.waitMilliseconds ?? 0;

  if (waitMilliseconds > 0) {
    await waitForDesignReply(page, projectId, null, 0, waitMilliseconds);
  }

  // The home composer opens the project. Its generated name is replaced when the URL is ready.
  await postDesign(page, "UpdateProject", { projectId, name: projectName });

  const project = await getProject(page, projectId);
  const hasRequestedName = project.name == projectName;

  if (hasRequestedName == false) {
    throw new Error(
      `${DESIGN_LABEL}: project ${projectId} kept its generated name instead of "${projectName}".`,
    );
  }

  return project;
}

function pickActiveChatId(
  documentFields: Record<string, unknown>,
): string | null {
  const activeChatFields = documentFields["viewState"];

  if (isPlainObject(activeChatFields) == false) {
    return null;
  }

  return pickStringField(activeChatFields["activeChatId"]);
}

function isOpenChat(
  documentFields: Record<string, unknown>,
  chatId: string | null,
): boolean {
  if (chatId == null) {
    return false;
  }

  const chats = documentFields["chats"];

  if (isPlainObject(chats) == false) {
    return false;
  }

  return isPlainObject(chats[chatId]);
}

function listMessages(chatFields: Record<string, unknown>): DesignMessage[] {
  const messages = chatFields["messages"];
  const listed: DesignMessage[] = [];

  if (Array.isArray(messages) == false) {
    return listed;
  }

  for (const messageFields of messages) {
    if (isPlainObject(messageFields) == false) {
      continue;
    }

    const role = pickStringField(messageFields["role"]);

    if (role == null) {
      continue;
    }

    listed.push({
      id: pickStringField(messageFields["id"]),
      role,
      kind: pickStringField(messageFields["kind"]),
      messageCopy: pickStringField(messageFields["content"]),
      sentAt: pickStringField(messageFields["timestamp"]),
    });
  }

  return listed;
}

function pickConversation(
  chatFields: Record<string, unknown>,
  activeChatId: string | null,
  open: boolean,
): DesignConversation | null {
  const id = pickStringField(chatFields["id"]);

  if (id == null || id.length == 0) {
    return null;
  }

  const titleWords = pickStringField(chatFields["title"]);
  let title = "Chat";

  if (titleWords != null && titleWords.length > 0) {
    title = titleWords;
  }

  const messageList = chatFields["messages"];
  let messageCount = 0;

  if (Array.isArray(messageList)) {
    messageCount = messageList.length;
  }

  return {
    id,
    title,
    messageCount,
    marks: {
      lastOpened: pickStringField(chatFields["lastOpened"]),
      active: id == activeChatId,
      open,
    },
  };
}

function listConversations(
  documentFields: Record<string, unknown>,
): DesignConversation[] {
  const activeChatId = pickActiveChatId(documentFields);
  const conversations: DesignConversation[] = [];
  const chats = documentFields["chats"];

  if (isPlainObject(chats)) {
    for (const chatFields of Object.values(chats)) {
      if (isPlainObject(chatFields) == false) {
        continue;
      }

      const conversation = pickConversation(chatFields, activeChatId, true);

      if (conversation != null) {
        conversations.push(conversation);
      }
    }
  }

  const closedChats = documentFields["closedChats"];

  if (Array.isArray(closedChats) == false) {
    return conversations;
  }

  for (const closedChat of closedChats) {
    if (isPlainObject(closedChat) == false) {
      continue;
    }

    const conversation = pickConversation(closedChat, activeChatId, false);

    if (conversation != null) {
      conversations.push(conversation);
    }
  }

  return conversations;
}

function findClosedChat(
  documentFields: Record<string, unknown>,
  conversationId: string,
): Record<string, unknown> | null {
  const closedChats = documentFields["closedChats"];

  if (Array.isArray(closedChats) == false) {
    return null;
  }

  for (const closedChat of closedChats) {
    if (isPlainObject(closedChat) == false) {
      continue;
    }

    if (pickStringField(closedChat["id"]) == conversationId) {
      return closedChat;
    }
  }

  return null;
}

function findChat(
  documentFields: Record<string, unknown>,
  conversationId: string | null,
): Record<string, unknown> | null {
  const chats = documentFields["chats"];
  let chatId = conversationId;

  if (chatId == null) {
    chatId = pickActiveChatId(documentFields);
  }

  if (chatId == null) {
    if (isPlainObject(chats) == false) {
      return null;
    }

    let lastChat: Record<string, unknown> | null = null;

    for (const chatFields of Object.values(chats)) {
      if (isPlainObject(chatFields)) {
        lastChat = chatFields;
      }
    }

    return lastChat;
  }

  if (isPlainObject(chats)) {
    const openChat = chats[chatId];

    if (isPlainObject(openChat)) {
      return openChat;
    }
  }

  return findClosedChat(documentFields, chatId);
}

function listLastMessages(
  messages: readonly DesignMessage[],
  limit: number,
): DesignMessage[] {
  if (messages.length <= limit) {
    return [...messages];
  }

  return messages.slice(messages.length - limit);
}

function parseProjectDocument(
  encodedDocument: string,
): Record<string, unknown> {
  const decodedDocument = Buffer.from(
    encodedDocument,
    BASE64_ENCODING,
  ).toString("utf8");
  let parsed: unknown;

  try {
    parsed = JSON.parse(decodedDocument);
  } catch (error) {
    const isSyntaxError = error instanceof SyntaxError;

    if (isSyntaxError == false) {
      throw error;
    }

    throw new Error(`${DESIGN_LABEL} project document was not JSON.`);
  }

  if (isPlainObject(parsed) == false) {
    throw new Error(`${DESIGN_LABEL} project document was not an object.`);
  }

  return parsed;
}

async function getProjectDocument(
  page: ChromeTab,
  projectId: string,
): Promise<DesignDocumentLoad> {
  const reply = await postDesign(page, "GetProjectData", { projectId });
  const encodedDocument = pickStringField(reply["data"]);
  const version = pickStringField(reply["version"]);

  if (encodedDocument == null || encodedDocument.length == 0) {
    return {
      documentFields: { chats: {}, closedChats: [] },
      version,
      encodedDocument: null,
    };
  }

  return {
    documentFields: parseProjectDocument(encodedDocument),
    version,
    encodedDocument,
  };
}

function clickDesignTemplate(templateName: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const buttons = document.querySelectorAll("button[aria-pressed][aria-label]");
  let buttonLabel = "";

  for (const button of buttons) {
    buttonLabel = button.getAttribute("aria-label") ?? "";

    if (buttonLabel.toLowerCase() != templateName.toLowerCase()) {
      continue;
    }

    if (button.getAttribute("aria-pressed") == "true") {
      return true;
    }

    if (button instanceof HTMLElement) {
      button.click();
    }

    return true;
  }

  return false;
}

async function chooseDesignTemplate(
  page: ChromeTab,
  templateName: string,
): Promise<void> {
  const template = findDesignLabel(templateName, DESIGN_TEMPLATES);

  if (template == null) {
    throw new Error(
      `${DESIGN_LABEL}: no template matches "${templateName}". Templates: ${DESIGN_TEMPLATES.join(", ")}`,
    );
  }

  const clicked = await page.evaluate(clickDesignTemplate, template);

  if (clicked == true) {
    return;
  }

  throw new Error(
    `${DESIGN_LABEL}: the "${template}" template is not on the home tray.`,
  );
}

async function attachDesignFiles(
  page: ChromeTab,
  filePaths: readonly string[] | undefined,
): Promise<void> {
  if (filePaths == null || filePaths.length == 0) {
    return;
  }

  const importCount = await page.count(IMPORT_BUTTON);

  if (importCount > 0) {
    await page.clickFirst([IMPORT_BUTTON]);

    const pickedFromMenu = await page.pickFiles?.(
      [ATTACH_FILE_BUTTON],
      filePaths,
    );

    if (pickedFromMenu == true) {
      return;
    }
  }

  const picked = await page.pickFiles?.([ATTACH_BUTTON], filePaths);

  if (picked == true) {
    return;
  }

  const filled = await page.setInputFiles(DESIGN_FILE_FIELD, filePaths);

  if (filled) {
    return;
  }

  throw new Error(`${DESIGN_LABEL}: the file chooser was not found.`);
}

async function waitForDesignProjectId(page: ChromeTab): Promise<string | null> {
  const openProjectId = pickProjectId(page.url());

  if (openProjectId != null) {
    return openProjectId;
  }

  const deadline = Date.now() + DESIGN_PROJECT_URL_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    await setTimeout(DESIGN_TURN_POLL_MILLISECONDS);

    const projectId = pickProjectId(page.url());

    if (projectId != null) {
      return projectId;
    }
  }

  return null;
}

async function waitForDesignReply(
  page: ChromeTab,
  projectId: string,
  conversationId: string | null,
  earlierCount: number,
  waitMilliseconds: number,
): Promise<string | null> {
  const startedAt = Date.now();
  let sawStop = false;

  while (Date.now() - startedAt < waitMilliseconds) {
    await setTimeout(DESIGN_TURN_POLL_MILLISECONDS);

    const stopCount = await page.count(STOP_CONTROL);

    if (stopCount > 0) {
      sawStop = true;
      continue;
    }

    const gracePassed =
      Date.now() - startedAt >= DESIGN_TURN_GRACE_MILLISECONDS;

    if (sawStop == false && gracePassed == false) {
      continue;
    }

    const loaded = await getProjectDocument(page, projectId);
    const messageCount = countChatMessages(
      loaded.documentFields,
      conversationId,
    );
    const hasNewMessage = messageCount > earlierCount;

    if (hasNewMessage == false) {
      continue;
    }

    return getLatestAssistantCopy(loaded.documentFields, conversationId);
  }

  throw new Error(`${DESIGN_LABEL}: the reply did not finish.`);
}

async function saveDesignDocument(
  page: ChromeTab,
  projectId: string,
  loaded: DesignDocumentLoad,
): Promise<void> {
  const serialized = JSON.stringify(loaded.documentFields);
  const encodedEdited = Buffer.from(serialized, "utf8").toString(
    BASE64_ENCODING,
  );
  const updateFields: Record<string, unknown> = {
    projectId,
    // UpdateProjectData names the document field data.
    data: encodedEdited,
  };

  if (loaded.version != null) {
    updateFields["expectedVersion"] = loaded.version;
  }

  await postDesign(page, "UpdateProjectData", updateFields);
}

function listConversationIds(
  documentFields: Record<string, unknown>,
): string[] {
  const knownIds: string[] = [];
  const chats = documentFields["chats"];

  if (isPlainObject(chats)) {
    for (const chatId of Object.keys(chats)) {
      knownIds.push(chatId);
    }
  }

  const closedChats = documentFields["closedChats"];

  if (Array.isArray(closedChats) == false) {
    return knownIds;
  }

  for (const closedChat of closedChats) {
    if (isPlainObject(closedChat) == false) {
      continue;
    }

    const chatId = pickStringField(closedChat["id"]);

    if (chatId != null && chatId.length > 0) {
      knownIds.push(chatId);
    }
  }

  return knownIds;
}

function findNewConversationId(
  documentFields: Record<string, unknown>,
  knownIds: readonly string[],
): string | null {
  const chats = documentFields["chats"];

  if (isPlainObject(chats) == false) {
    return null;
  }

  for (const chatId of Object.keys(chats)) {
    if (knownIds.includes(chatId)) {
      continue;
    }

    return chatId;
  }

  return null;
}

function countChatMessages(
  documentFields: Record<string, unknown>,
  conversationId: string | null,
): number {
  const chatFields = findChat(documentFields, conversationId);

  if (chatFields == null) {
    return 0;
  }

  const messages = chatFields["messages"];

  if (Array.isArray(messages) == false) {
    return 0;
  }

  return messages.length;
}

function getLatestAssistantCopy(
  documentFields: Record<string, unknown>,
  conversationId: string | null,
): string | null {
  const chatFields = findChat(documentFields, conversationId);

  if (chatFields == null) {
    return null;
  }

  const messages = listMessages(chatFields);
  let index = messages.length - 1;

  while (index >= 0) {
    const message = messages[index];

    index -= 1;

    if (message == null) {
      continue;
    }

    if (message.role != "assistant") {
      continue;
    }

    return message.messageCopy;
  }

  return null;
}

function activateChat(
  documentFields: Record<string, unknown>,
  projectId: string,
  conversationId: string,
): boolean {
  const activeChatId = pickActiveChatId(documentFields);
  const isAlreadyOpen =
    activeChatId == conversationId &&
    isOpenChat(documentFields, conversationId);

  if (isAlreadyOpen) {
    return false;
  }

  let openChatFields = documentFields["viewState"];

  if (isPlainObject(openChatFields) == false) {
    openChatFields = {};
    documentFields["viewState"] = openChatFields;
  }

  if (isPlainObject(openChatFields)) {
    openChatFields["activeChatId"] = conversationId;
  }

  const chats = documentFields["chats"];

  if (isPlainObject(chats) && isPlainObject(chats[conversationId])) {
    return true;
  }

  const closedChat = findClosedChat(documentFields, conversationId);

  if (closedChat == null) {
    throw new Error(
      `${DESIGN_LABEL} project ${projectId} has no conversation ${conversationId}.`,
    );
  }

  if (isPlainObject(chats)) {
    chats[conversationId] = closedChat;
  } else {
    documentFields["chats"] = { [conversationId]: closedChat };
  }

  const closedChats = documentFields["closedChats"];

  if (Array.isArray(closedChats) == false) {
    return true;
  }

  const stillClosed: unknown[] = [];

  for (const closed of closedChats) {
    if (isPlainObject(closed) == false) {
      stillClosed.push(closed);
      continue;
    }

    if (pickStringField(closed["id"]) == conversationId) {
      continue;
    }

    stillClosed.push(closed);
  }

  documentFields["closedChats"] = stillClosed;

  return true;
}

function renameChat(
  documentFields: Record<string, unknown>,
  projectId: string,
  conversationId: string,
  nextTitle: string,
): void {
  const chats = documentFields["chats"];

  if (isPlainObject(chats)) {
    const openChat = chats[conversationId];

    if (isPlainObject(openChat)) {
      openChat["title"] = nextTitle;
      openChat["titleIsGenerated"] = false;
      return;
    }
  }

  const closedChat = findClosedChat(documentFields, conversationId);

  if (closedChat != null) {
    closedChat["title"] = nextTitle;
    closedChat["titleIsGenerated"] = false;
    return;
  }

  throw new Error(
    `${DESIGN_LABEL} project ${projectId} has no conversation ${conversationId}.`,
  );
}

function pickMimeType(filePath: string): string {
  const extension = extname(filePath).toLowerCase();
  const mimeType = MIME_BY_EXTENSION[extension];

  if (mimeType == null) {
    return "application/octet-stream";
  }

  return mimeType;
}

function pickFileSize(sizeField: unknown): number | null {
  if (typeof sizeField == "number" && Number.isFinite(sizeField)) {
    return sizeField;
  }

  if (typeof sizeField != "string") {
    return null;
  }

  const parsedSize = Number(sizeField);

  if (Number.isFinite(parsedSize) == false) {
    return null;
  }

  return parsedSize;
}

function pickDesignFile(fileFields: Record<string, unknown>): DesignFile {
  const path = pickStringField(fileFields["path"]);

  if (path == null || path.length == 0) {
    throw new Error(
      `${DESIGN_LABEL} ListFiles: unexpected reply shape (no path).`,
    );
  }

  const kindWords = pickStringField(fileFields["type"]);
  let kind = "file";

  // An omitted type is a file. Connect JSON leaves the default off the reply.
  if (kindWords != null && kindWords.length > 0) {
    kind = kindWords;
  }

  return {
    path,
    kind,
    size: pickFileSize(fileFields["size"]),
    mimeType: pickStringField(fileFields["contentType"]),
    updatedAt: pickStringField(fileFields["updatedAt"]),
  };
}

async function listStoredFiles(
  page: ChromeTab,
  projectId: string,
): Promise<DesignFile[]> {
  const files: DesignFile[] = [];
  let pageCount = 0;
  let pageLength = 0;

  while (pageCount < MAX_FILE_PAGES) {
    pageCount += 1;

    const reply = await postDesign(page, "ListFiles", {
      projectId,
      depth: FILE_LIST_DEPTH,
      offset: files.length,
    });
    const listed = reply["entries"];

    if (listed != null && Array.isArray(listed) == false) {
      throw new Error(`${DESIGN_LABEL} ListFiles: unexpected reply shape.`);
    }

    pageLength = 0;

    if (Array.isArray(listed)) {
      for (const listedFile of listed) {
        if (isPlainObject(listedFile) == false) {
          throw new Error(`${DESIGN_LABEL} ListFiles: unexpected reply shape.`);
        }

        files.push(pickDesignFile(listedFile));
        pageLength += 1;
      }
    }

    if (pageLength == 0) {
      return files;
    }

    const totalField = reply["total"];

    if (typeof totalField == "number" && Number.isFinite(totalField)) {
      if (files.length >= totalField) {
        return files;
      }
    }
  }

  throw new Error(
    `${DESIGN_LABEL} ListFiles had more than ${MAX_FILE_PAGES} pages.`,
  );
}

function pickStoredFiles(reply: Record<string, unknown>): DesignStoredFile[] {
  const listed = reply["files"];
  const stored: DesignStoredFile[] = [];

  if (Array.isArray(listed) == false) {
    throw new Error(`${DESIGN_LABEL} WriteFiles: unexpected reply shape.`);
  }

  for (const listedFile of listed) {
    if (isPlainObject(listedFile) == false) {
      throw new Error(`${DESIGN_LABEL} WriteFiles: unexpected reply shape.`);
    }

    const path = pickStringField(listedFile["path"]);

    if (path == null || path.length == 0) {
      throw new Error(
        `${DESIGN_LABEL} WriteFiles: unexpected reply shape (no path).`,
      );
    }

    stored.push({
      path,
      version: pickStringField(listedFile["version"]),
    });
  }

  return stored;
}

function joinDownloadPath(directory: string, projectPath: string): string {
  const target = findPathInsideFolder(directory, projectPath);

  if (target != null) {
    return target;
  }

  throw new Error(
    `${DESIGN_LABEL} file path escapes the download folder: ${projectPath}`,
  );
}

function requireShareAccess(access: string): DesignShareAccess {
  switch (access) {
    case "private":
      return "private";
    case "workspace":
      return "workspace";
    default:
      throw new Error(
        `${DESIGN_LABEL}: unknown share access "${access}". Use private or workspace.`,
      );
  }
}

function requireSharePermission(permission: string): DesignSharePermission {
  switch (permission) {
    case "view":
      return "view";
    case "comment":
      return "comment";
    case "edit":
      return "edit";
    default:
      throw new Error(
        `${DESIGN_LABEL}: unknown share permission "${permission}". Use view, comment, or edit.`,
      );
  }
}

function shareWire(
  access: DesignShareAccess,
  permission: DesignSharePermission,
): DesignShareWire {
  let scope = "SCOPE_INVITED";

  if (access == "workspace") {
    scope = "SCOPE_ORG";
  }

  switch (permission) {
    case "view":
      return { scope, linkPermission: "LINK_PERMISSION_VIEW" };
    case "comment":
      return { scope, linkPermission: "LINK_PERMISSION_COMMENT" };
    case "edit":
      return { scope, linkPermission: "LINK_PERMISSION_EDIT" };
  }
}
