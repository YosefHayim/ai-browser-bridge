// Picks a Claude Design operation from command words and runs it on the design tab.
// Share access and permission are checked later by the design class, not here.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  DESIGN_TURN_WAIT_MILLISECONDS,
  type DesignProjectRequest,
  type DesignTurnRequest,
  design,
} from "./design.ts";

const unknownDesignVerbSentence =
  "Use status, list-projects, catalog, choose-model, open, create, send, conversation, new-conversation, open-conversation, rename-conversation, rename-project, duplicate, star, unstar, design-systems, delete-project, list-files, put-files, delete-files, download-files, download-zip, or share.";

export type DesignAction =
  | { verb: "status" }
  | { verb: "list-projects"; query?: string }
  | { verb: "catalog" }
  | { verb: "choose-model"; modelName: string; effort?: string }
  | { verb: "open"; projectId: string }
  | {
      verb: "create";
      projectName: string;
      prompt?: string;
      template?: string;
      filePaths?: readonly string[];
      waitMilliseconds?: number;
    }
  | {
      verb: "send";
      projectId: string;
      message: string;
      conversationId?: string;
      filePaths?: readonly string[];
      waitMilliseconds?: number;
    }
  | { verb: "conversation"; projectId: string; conversationId?: string }
  | { verb: "new-conversation"; projectId: string }
  | { verb: "open-conversation"; projectId: string; conversationId: string }
  | {
      verb: "rename-conversation";
      projectId: string;
      conversationId: string;
      nextTitle: string;
    }
  | { verb: "rename-project"; projectId: string; nextName: string }
  | { verb: "duplicate"; projectId: string }
  | { verb: "star"; projectId: string }
  | { verb: "unstar"; projectId: string }
  | {
      verb: "design-systems";
      projectId: string;
      designSystemIds: readonly string[];
    }
  | { verb: "delete-project"; projectId: string }
  | { verb: "list-files"; projectId: string }
  | { verb: "put-files"; projectId: string; filePaths: readonly string[] }
  | { verb: "delete-files"; projectId: string; filePaths: readonly string[] }
  | {
      verb: "download-files";
      projectId: string;
      directory: string;
      filePaths?: readonly string[];
    }
  | { verb: "download-zip"; projectId: string; directory: string }
  | {
      verb: "share";
      projectId: string;
      access: string;
      permission: string;
    };

export interface DesignActionExtras {
  prompt?: string;
  effort?: string;
  filePaths?: readonly string[];
  template?: string;
  conversationId?: string;
  waitMilliseconds?: number;
}

export function pickDesignAction(
  positionals: readonly string[],
  extras?: DesignActionExtras,
): DesignAction {
  const verb = pickDesignWord(positionals[0]);

  switch (verb) {
    case "status":
      return pickStatusAction(positionals);
    case "list-projects":
      return pickProjectListAction(positionals);
    case "catalog":
      return pickCatalogAction(positionals);
    case "choose-model":
      return pickPresetChoice(positionals, extras);
    case "open":
      return pickOpenAction(positionals);
    case "create":
      return pickCreateAction(positionals, extras);
    case "send":
      return pickSendAction(positionals, extras);
    case "conversation":
      return pickConversationAction(positionals);
    case "new-conversation":
      return pickNewConversationAction(positionals);
    case "open-conversation":
      return pickOpenConversationAction(positionals);
    case "rename-conversation":
      return pickRenameConversationAction(positionals);
    case "rename-project":
      return pickRenameProjectAction(positionals);
    case "duplicate":
      return pickDuplicateAction(positionals);
    case "star":
      return pickStarAction(positionals);
    case "unstar":
      return pickUnstarAction(positionals);
    case "design-systems":
      return pickDesignSystemsAction(positionals);
    case "delete-project":
      return pickDeleteProjectAction(positionals);
    case "list-files":
      return pickListFilesAction(positionals);
    case "put-files":
      return pickPutFilesAction(positionals, extras);
    case "delete-files":
      return pickDeleteFilesAction(positionals);
    case "download-files":
      return pickDownloadFilesAction(positionals);
    case "download-zip":
      return pickDownloadZipAction(positionals);
    case "share":
      return pickShareAction(positionals);
    default:
      throw new Error(unknownDesignVerbSentence);
  }
}

export async function runDesignAction(page: ChromeTab, action: DesignAction) {
  switch (action.verb) {
    case "status":
      return await design.getStatus(page);
    case "list-projects": {
      const query = action.query;

      if (query == null) {
        return await design.listProjects(page);
      }

      return await design.listProjects(page, query);
    }
    case "catalog":
      return await design.getCatalog(page);
    case "choose-model": {
      const effort = action.effort;

      if (effort == null) {
        return await design.chooseModel(page, action.modelName);
      }

      return await design.chooseModel(page, action.modelName, effort);
    }
    case "open":
      return await design.openProject(page, action.projectId);
    case "create": {
      const prompt = action.prompt;

      if (prompt == null) {
        return await design.createProject(page, action.projectName);
      }

      return await design.createProject(
        page,
        action.projectName,
        prompt,
        pickProjectRequest(action),
      );
    }
    case "send":
      return await design.sendMessage(
        page,
        action.projectId,
        action.message,
        pickTurnRequest(action),
      );
    case "new-conversation":
      return await design.startConversation(page, action.projectId);
    case "open-conversation":
      return await design.openConversation(
        page,
        action.projectId,
        action.conversationId,
      );
    case "conversation": {
      const conversationId = action.conversationId;

      if (conversationId == null) {
        return await design.getConversation(page, action.projectId);
      }

      return await design.getConversation(
        page,
        action.projectId,
        conversationId,
      );
    }
    case "rename-conversation":
      return await design.renameConversation(
        page,
        action.projectId,
        action.conversationId,
        action.nextTitle,
      );
    case "rename-project":
      return await design.renameProject(
        page,
        action.projectId,
        action.nextName,
      );
    case "duplicate":
      return await design.duplicateProject(page, action.projectId);
    case "star":
      return await design.starProject(page, action.projectId);
    case "unstar":
      return await design.starProject(page, action.projectId, false);
    case "design-systems":
      return await design.setDesignSystems(
        page,
        action.projectId,
        action.designSystemIds,
      );
    case "delete-project":
      return await design.deleteProject(page, action.projectId);
    case "list-files":
      return await design.listFiles(page, action.projectId);
    case "put-files":
      return await design.putFiles(page, action.projectId, action.filePaths);
    case "delete-files":
      return await design.deleteFiles(page, action.projectId, action.filePaths);
    case "download-files": {
      const projectPaths = action.filePaths;

      if (projectPaths == null) {
        return await design.downloadFiles(
          page,
          action.projectId,
          action.directory,
        );
      }

      const isProjectPathListEmpty = projectPaths.length == 0;

      if (isProjectPathListEmpty) {
        return await design.downloadFiles(
          page,
          action.projectId,
          action.directory,
        );
      }

      return await design.downloadFiles(
        page,
        action.projectId,
        action.directory,
        projectPaths,
      );
    }
    case "download-zip":
      return await design.downloadZip(page, action.projectId, action.directory);
    case "share":
      return await design.shareProject(
        page,
        action.projectId,
        action.access,
        action.permission,
      );
  }
}

function pickStatusAction(positionals: readonly string[]): DesignAction {
  const hasExtraStatusWords = positionals.length != 1;

  if (hasExtraStatusWords) {
    throw new Error("Design status does not take more words.");
  }

  return { verb: "status" };
}

function pickProjectListAction(positionals: readonly string[]): DesignAction {
  const queryWords = positionals.slice(1);
  const isQueryMissing = queryWords.length == 0;

  if (isQueryMissing) {
    return { verb: "list-projects" };
  }

  // A blank query word is not a search. This verb has no other refusal sentence.
  const query = pickJoinedDesignWords(queryWords, unknownDesignVerbSentence);

  return { verb: "list-projects", query };
}

function pickCatalogAction(positionals: readonly string[]): DesignAction {
  const hasExtraCatalogWords = positionals.length != 1;

  if (hasExtraCatalogWords) {
    throw new Error("Design catalog does not take more words.");
  }

  return { verb: "catalog" };
}

function pickPresetChoice(
  positionals: readonly string[],
  extras: DesignActionExtras | undefined,
): DesignAction {
  const presetName = pickJoinedDesignWords(
    positionals.slice(1),
    "Pass the model name.",
  );
  const effort = pickSuppliedPhrase(extras?.effort);

  if (effort == null) {
    return { verb: "choose-model", modelName: presetName };
  }

  return { verb: "choose-model", modelName: presetName, effort };
}

function pickOpenAction(positionals: readonly string[]): DesignAction {
  const projectId = pickLoneProjectId(positionals);

  return { verb: "open", projectId };
}

function pickCreateAction(
  positionals: readonly string[],
  extras: DesignActionExtras | undefined,
): DesignAction {
  const projectName = pickJoinedDesignWords(
    positionals.slice(1),
    "Pass the project name.",
  );
  const prompt = pickSuppliedPhrase(extras?.prompt);
  const template = pickSuppliedPhrase(extras?.template);
  const uploadPaths = extras?.filePaths;
  const hasUploadPaths = uploadPaths != null && uploadPaths.length > 0;
  const waitMilliseconds = pickSuppliedWait(extras?.waitMilliseconds);

  if (prompt == null) {
    if (template != null) {
      throw new Error("A template needs a prompt.");
    }

    if (hasUploadPaths) {
      throw new Error("A file needs a prompt.");
    }

    return { verb: "create", projectName };
  }

  const created: DesignAction = { verb: "create", projectName, prompt };

  if (created.verb != "create") {
    return created;
  }

  if (template != null) {
    created.template = template;
  }

  if (hasUploadPaths && uploadPaths != null) {
    created.filePaths = uploadPaths;
  }

  if (waitMilliseconds != null) {
    created.waitMilliseconds = waitMilliseconds;
  }

  return created;
}

function pickSendAction(
  positionals: readonly string[],
  extras: DesignActionExtras | undefined,
): DesignAction {
  const projectId = pickDesignWord(positionals[1]);
  const messageWords = positionals.slice(2);
  const isProjectIdBlank = projectId.length == 0;
  const isMessageMissing = messageWords.length == 0;

  if (isProjectIdBlank || isMessageMissing) {
    throw new Error("Pass the project id and the message.");
  }

  const message = pickJoinedDesignWords(
    messageWords,
    "Pass the project id and the message.",
  );

  const sent: DesignAction = { verb: "send", projectId, message };

  if (sent.verb != "send") {
    return sent;
  }

  const conversationId = pickSuppliedPhrase(extras?.conversationId);
  const uploadPaths = extras?.filePaths;
  const hasUploadPaths = uploadPaths != null && uploadPaths.length > 0;
  const waitMilliseconds = pickSuppliedWait(extras?.waitMilliseconds);

  if (conversationId != null) {
    sent.conversationId = conversationId;
  }

  if (hasUploadPaths && uploadPaths != null) {
    sent.filePaths = uploadPaths;
  }

  if (waitMilliseconds != null) {
    sent.waitMilliseconds = waitMilliseconds;
  }

  return sent;
}

function pickConversationAction(positionals: readonly string[]): DesignAction {
  const hasTooManyConversationIds = positionals.length > 3;

  if (hasTooManyConversationIds) {
    throw new Error("Pass one conversation id.");
  }

  const projectId = pickDesignWord(positionals[1]);
  const isProjectIdBlank = projectId.length == 0;

  if (isProjectIdBlank) {
    throw new Error("Pass the project id.");
  }

  const isConversationIdOmitted = positionals.length == 2;

  if (isConversationIdOmitted) {
    return { verb: "conversation", projectId };
  }

  const conversationId = pickDesignWord(positionals[2]);
  const isConversationIdBlank = conversationId.length == 0;

  if (isConversationIdBlank) {
    throw new Error("Pass one conversation id.");
  }

  return { verb: "conversation", projectId, conversationId };
}

function pickRenameConversationAction(
  positionals: readonly string[],
): DesignAction {
  const projectId = pickDesignWord(positionals[1]);
  const conversationId = pickDesignWord(positionals[2]);
  const titleWords = positionals.slice(3);
  const isProjectIdBlank = projectId.length == 0;
  const isConversationIdBlank = conversationId.length == 0;
  const isTitleMissing = titleWords.length == 0;

  if (isProjectIdBlank || isConversationIdBlank || isTitleMissing) {
    throw new Error(
      "Pass the project id, the conversation id, and the new title.",
    );
  }

  const nextTitle = pickJoinedDesignWords(
    titleWords,
    "Pass the project id, the conversation id, and the new title.",
  );

  return {
    verb: "rename-conversation",
    projectId,
    conversationId,
    nextTitle,
  };
}

function pickRenameProjectAction(positionals: readonly string[]): DesignAction {
  const projectId = pickDesignWord(positionals[1]);
  const nameWords = positionals.slice(2);
  const isProjectIdBlank = projectId.length == 0;
  const isNameMissing = nameWords.length == 0;

  if (isProjectIdBlank || isNameMissing) {
    throw new Error("Pass the project id and the new name.");
  }

  const nextName = pickJoinedDesignWords(
    nameWords,
    "Pass the project id and the new name.",
  );

  return { verb: "rename-project", projectId, nextName };
}

function pickDuplicateAction(positionals: readonly string[]): DesignAction {
  const projectId = pickLoneProjectId(positionals);

  return { verb: "duplicate", projectId };
}

function pickStarAction(positionals: readonly string[]): DesignAction {
  const projectId = pickLoneProjectId(positionals);

  return { verb: "star", projectId };
}

function pickUnstarAction(positionals: readonly string[]): DesignAction {
  const projectId = pickLoneProjectId(positionals);

  return { verb: "unstar", projectId };
}

function pickNewConversationAction(
  positionals: readonly string[],
): DesignAction {
  const projectId = pickLoneProjectId(positionals);

  return { verb: "new-conversation", projectId };
}

function pickOpenConversationAction(
  positionals: readonly string[],
): DesignAction {
  const hasWrongWordCount = positionals.length != 3;

  if (hasWrongWordCount) {
    throw new Error("Pass the project id and the conversation id.");
  }

  const projectId = pickDesignWord(positionals[1]);
  const conversationId = pickDesignWord(positionals[2]);
  const isProjectIdBlank = projectId.length == 0;
  const isConversationIdBlank = conversationId.length == 0;

  if (isProjectIdBlank || isConversationIdBlank) {
    throw new Error("Pass the project id and the conversation id.");
  }

  return { verb: "open-conversation", projectId, conversationId };
}

function pickDesignSystemsAction(positionals: readonly string[]): DesignAction {
  const projectId = pickDesignWord(positionals[1]);
  const isProjectIdBlank = projectId.length == 0;

  if (isProjectIdBlank) {
    throw new Error("Pass the project id.");
  }

  const designSystemIds = pickDesignPaths(
    positionals.slice(2),
    "Pass the project id.",
  );

  return { verb: "design-systems", projectId, designSystemIds };
}

function pickDeleteProjectAction(positionals: readonly string[]): DesignAction {
  const projectId = pickLoneProjectId(positionals);

  return { verb: "delete-project", projectId };
}

function pickListFilesAction(positionals: readonly string[]): DesignAction {
  const projectId = pickLoneProjectId(positionals);

  return { verb: "list-files", projectId };
}

function pickPutFilesAction(
  positionals: readonly string[],
  extras: DesignActionExtras | undefined,
): DesignAction {
  const projectId = pickLoneProjectId(positionals);
  const uploadPaths = extras?.filePaths;

  if (uploadPaths == null) {
    throw new Error("Pass the files with --file.");
  }

  const isUploadListEmpty = uploadPaths.length == 0;

  if (isUploadListEmpty) {
    throw new Error("Pass the files with --file.");
  }

  return { verb: "put-files", projectId, filePaths: uploadPaths };
}

function pickDeleteFilesAction(positionals: readonly string[]): DesignAction {
  const projectId = pickDesignWord(positionals[1]);
  const pathWords = positionals.slice(2);
  const isProjectIdBlank = projectId.length == 0;
  const isPathListMissing = pathWords.length == 0;

  if (isProjectIdBlank || isPathListMissing) {
    throw new Error("Pass the project id and the file paths.");
  }

  const filePaths = pickDesignPaths(
    pathWords,
    "Pass the project id and the file paths.",
  );

  return { verb: "delete-files", projectId, filePaths };
}

function pickDownloadFilesAction(positionals: readonly string[]): DesignAction {
  const projectId = pickDesignWord(positionals[1]);
  const directory = pickDesignWord(positionals[2]);
  const isProjectIdBlank = projectId.length == 0;
  const isDirectoryBlank = directory.length == 0;

  if (isProjectIdBlank || isDirectoryBlank) {
    throw new Error("Pass the project id and the directory.");
  }

  const pathWords = positionals.slice(3);
  const isPathListMissing = pathWords.length == 0;

  if (isPathListMissing) {
    return { verb: "download-files", projectId, directory };
  }

  const filePaths = pickDesignPaths(
    pathWords,
    "Pass the project id and the directory.",
  );

  return { verb: "download-files", projectId, directory, filePaths };
}

function pickDownloadZipAction(positionals: readonly string[]): DesignAction {
  const isZipWordCountWrong = positionals.length != 3;

  if (isZipWordCountWrong) {
    throw new Error("Pass the project id and the directory.");
  }

  const projectId = pickDesignWord(positionals[1]);
  const directory = pickDesignWord(positionals[2]);
  const isProjectIdBlank = projectId.length == 0;
  const isDirectoryBlank = directory.length == 0;

  if (isProjectIdBlank || isDirectoryBlank) {
    throw new Error("Pass the project id and the directory.");
  }

  return { verb: "download-zip", projectId, directory };
}

function pickShareAction(positionals: readonly string[]): DesignAction {
  const isShareWordCountWrong = positionals.length != 4;

  if (isShareWordCountWrong) {
    throw new Error("Pass the project id, the access, and the permission.");
  }

  const projectId = pickDesignWord(positionals[1]);
  const access = pickDesignWord(positionals[2]);
  const permission = pickDesignWord(positionals[3]);
  const isProjectIdBlank = projectId.length == 0;
  const isAccessBlank = access.length == 0;
  const isPermissionBlank = permission.length == 0;

  if (isProjectIdBlank || isAccessBlank || isPermissionBlank) {
    throw new Error("Pass the project id, the access, and the permission.");
  }

  return { verb: "share", projectId, access, permission };
}

function pickLoneProjectId(positionals: readonly string[]): string {
  const isProjectIdCountWrong = positionals.length != 2;

  if (isProjectIdCountWrong) {
    throw new Error("Pass the project id.");
  }

  const projectId = pickDesignWord(positionals[1]);
  const isProjectIdBlank = projectId.length == 0;

  if (isProjectIdBlank) {
    throw new Error("Pass the project id.");
  }

  return projectId;
}

function pickDesignWord(word: string | undefined): string {
  const isWordMissing = word == null;

  if (isWordMissing) {
    return "";
  }

  return word.trim();
}

function pickJoinedDesignWords(
  words: readonly string[],
  refusalSentence: string,
): string {
  const isNameMissing = words.length == 0;

  if (isNameMissing) {
    throw new Error(refusalSentence);
  }

  const trimmedWords: string[] = [];

  for (const word of words) {
    const trimmedWord = word.trim();
    const isWordBlank = trimmedWord.length == 0;

    if (isWordBlank) {
      throw new Error(refusalSentence);
    }

    trimmedWords.push(trimmedWord);
  }

  return trimmedWords.join(" ");
}

function pickDesignPaths(
  pathWords: readonly string[],
  refusalSentence: string,
): string[] {
  const projectPaths: string[] = [];

  for (const pathWord of pathWords) {
    const projectPath = pathWord.trim();
    const isProjectPathBlank = projectPath.length == 0;

    if (isProjectPathBlank) {
      throw new Error(refusalSentence);
    }

    projectPaths.push(projectPath);
  }

  return projectPaths;
}

function pickProjectRequest(action: DesignAction): DesignProjectRequest {
  const request: DesignProjectRequest = {};

  if (action.verb != "create") {
    return request;
  }

  if (action.template != null) {
    request.template = action.template;
  }

  if (action.filePaths != null) {
    request.filePaths = action.filePaths;
  }

  const waitMilliseconds = action.waitMilliseconds;

  if (waitMilliseconds == null) {
    request.waitMilliseconds = DESIGN_TURN_WAIT_MILLISECONDS;
  } else {
    request.waitMilliseconds = waitMilliseconds;
  }

  return request;
}

function pickTurnRequest(action: DesignAction): DesignTurnRequest {
  const request: DesignTurnRequest = {};

  if (action.verb != "send") {
    return request;
  }

  if (action.conversationId != null) {
    request.conversationId = action.conversationId;
  }

  if (action.filePaths != null) {
    request.filePaths = action.filePaths;
  }

  const waitMilliseconds = action.waitMilliseconds;

  if (waitMilliseconds == null) {
    request.waitMilliseconds = DESIGN_TURN_WAIT_MILLISECONDS;
  } else {
    request.waitMilliseconds = waitMilliseconds;
  }

  return request;
}

function pickSuppliedWait(waitMilliseconds: number | undefined): number | null {
  if (waitMilliseconds == null) {
    return null;
  }

  const isWaitUnusable =
    Number.isFinite(waitMilliseconds) == false || waitMilliseconds < 0;

  if (isWaitUnusable) {
    throw new Error("Pass a timeout in milliseconds.");
  }

  return waitMilliseconds;
}

function pickSuppliedPhrase(phrase: string | undefined): string | null {
  const isPhraseMissing = phrase == null;

  if (isPhraseMissing) {
    return null;
  }

  const isPhraseEmpty = phrase.length == 0;

  if (isPhraseEmpty) {
    return null;
  }

  return phrase;
}
