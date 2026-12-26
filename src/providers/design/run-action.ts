// Runs one Claude Design action on the design tab.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { DesignAction } from "@/providers/design/action.ts";
import { design } from "@/providers/design/design.ts";
import { DESIGN_TURN_WAIT_MILLISECONDS } from "@/providers/design/messages.ts";
import type {
  DesignProjectRequest,
  DesignTurnRequest,
} from "@/providers/design/types.ts";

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
