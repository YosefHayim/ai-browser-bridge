// Reads everything bridge can do in ChatGPT besides asking, such as renaming a
// chat or downloading its files, from the typed words, and runs it on a Chrome tab.
// Each action calls the module that already does that work.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { deleteProject } from "@/providers/chatgpt/projects/delete.ts";
import { findSavedConversationId } from "@/providers/chatgpt/saved-conversation/find-by-prompt.ts";
import { clearComposerFiles } from "./attach-file.ts";
import {
  archiveConversation,
  listLooseConversations,
  moveConversation,
  renameConversation,
  searchConversationHistory,
} from "./change-conversation.ts";
import { turnOnChatConnector } from "./chat-connector.ts";
import {
  type ConversationFilesRequest,
  downloadConversationFiles,
  waitForGeneratedImages,
} from "./download-conversation-files.ts";
import { getLivePageStatus } from "./live-page-status.ts";
import { rewindLastPrompt } from "./rewind-last-prompt.ts";
import {
  askChatGptToScheduleTask,
  listScheduledTasks,
} from "./scheduled-tasks.ts";

export type ChatAction =
  | { name: "delete-project"; projectName: string }
  | {
      name: "rename-conversation";
      conversationId: string;
      nextTitle: string;
    }
  | { name: "archive-conversation"; conversationId: string }
  | {
      name: "move-conversation";
      conversationId: string;
      projectName: string;
    }
  | { name: "list-loose" }
  | { name: "search-history"; query: string }
  | { name: "list-tasks" }
  | { name: "create-task"; title: string; when: string; prompt: string }
  | {
      name: "download-files";
      directory: string;
      attachmentIds?: readonly string[];
      // The id or title of the chat; without it, the chat open on the page.
      conversation?: string;
    }
  | { name: "wait-images"; imageCount: number }
  | { name: "rewind"; replacement?: string }
  | { name: "live-status" }
  | { name: "turn-on-connector"; connectorName: string }
  | { name: "setup-connector"; connectorName: string }
  | { name: "clear-files" };

const unknownActionVerb =
  "Use delete-project, rename-conversation, archive-conversation, move-conversation, list-loose, search-history, list-tasks, create-task, download-files, download-conversation-files, wait-images, rewind, live-status, turn-on-connector, setup-connector, or clear-files.";

export function parseChatAction(positionals: readonly string[]): ChatAction {
  const verb = positionals[0];

  if (verb == "delete-project") {
    const projectName = joinActionWords(positionals.slice(1));
    const isProjectNameBlank = projectName.length == 0;

    if (isProjectNameBlank) {
      throw new Error("Pass the project name.");
    }

    return { name: "delete-project", projectName };
  }

  if (verb == "rename-conversation") {
    const conversationId = parseActionWord(positionals[1]);
    const nextTitle = joinActionWords(positionals.slice(2));
    const isRenameMissing = conversationId == null || nextTitle.length == 0;

    if (isRenameMissing) {
      throw new Error("Pass the conversation id and the new title.");
    }

    return { name: "rename-conversation", conversationId, nextTitle };
  }

  if (verb == "archive-conversation") {
    const conversationId = parseActionWord(positionals[1]);
    const isConversationIdMissing =
      positionals.length != 2 || conversationId == null;

    if (isConversationIdMissing) {
      throw new Error("Pass the conversation id.");
    }

    return { name: "archive-conversation", conversationId };
  }

  if (verb == "move-conversation") {
    const conversationId = parseActionWord(positionals[1]);
    const projectName = joinActionWords(positionals.slice(2));
    const isMoveMissing = conversationId == null || projectName.length == 0;

    if (isMoveMissing) {
      throw new Error("Pass the conversation id and the project name.");
    }

    return { name: "move-conversation", conversationId, projectName };
  }

  if (verb == "list-loose") {
    const hasExtraWords = positionals.length > 1;

    if (hasExtraWords) {
      throw new Error("Loose history does not take more words.");
    }

    return { name: "list-loose" };
  }

  if (verb == "search-history") {
    const query = joinActionWords(positionals.slice(1));
    const isQueryBlank = query.length == 0;

    if (isQueryBlank) {
      throw new Error("Pass the history query.");
    }

    return { name: "search-history", query };
  }

  if (verb == "list-tasks") {
    const hasExtraWords = positionals.length > 1;

    if (hasExtraWords) {
      throw new Error("Scheduled tasks list does not take more words.");
    }

    return { name: "list-tasks" };
  }

  if (verb == "create-task") {
    const title = parseActionWord(positionals[1]);
    const when = parseActionWord(positionals[2]);
    const prompt = joinActionWords(positionals.slice(3));
    const isTaskMissing = title == null || when == null || prompt.length == 0;

    if (isTaskMissing) {
      throw new Error("Pass the task title, the time, and the prompt.");
    }

    return { name: "create-task", title, when, prompt };
  }

  if (verb == "download-files") {
    return parseDownloadFilesAction(positionals.slice(1));
  }

  if (verb == "download-conversation-files") {
    const conversation = parseActionWord(positionals[1]);

    if (conversation == null) {
      throw new Error("Pass the conversation id or title.");
    }

    const download = parseDownloadFilesAction(positionals.slice(2));

    return { ...download, conversation };
  }

  if (verb == "wait-images") {
    const countWord = parseActionWord(positionals[1]);
    const hasSingleCountWord = positionals.length == 2 && countWord != null;

    if (hasSingleCountWord == false) {
      throw new Error("Pass how many images to wait for.");
    }

    const imageCount = Number(countWord);
    const isPositiveWholeNumber =
      Number.isInteger(imageCount) && imageCount > 0;

    if (isPositiveWholeNumber == false) {
      throw new Error("Pass how many images to wait for.");
    }

    return { name: "wait-images", imageCount };
  }

  if (verb == "rewind") {
    const replacement = joinActionWords(positionals.slice(1));
    const hasReplacement = replacement.length > 0;

    if (hasReplacement) {
      return { name: "rewind", replacement };
    }

    return { name: "rewind" };
  }

  if (verb == "live-status") {
    const hasExtraWords = positionals.length > 1;

    if (hasExtraWords) {
      throw new Error("Live page status does not take more words.");
    }

    return { name: "live-status" };
  }

  if (verb == "turn-on-connector") {
    const connectorName = joinActionWords(positionals.slice(1));
    const isConnectorNameBlank = connectorName.length == 0;

    if (isConnectorNameBlank) {
      throw new Error("Pass the connector name.");
    }

    return { name: "turn-on-connector", connectorName };
  }

  if (verb == "setup-connector") {
    const connectorName = joinActionWords(positionals.slice(1));
    const isConnectorNameBlank = connectorName.length == 0;

    if (isConnectorNameBlank) {
      throw new Error("Pass the connector name.");
    }

    return { name: "setup-connector", connectorName };
  }

  if (verb == "clear-files") {
    const hasExtraWords = positionals.length > 1;

    if (hasExtraWords) {
      throw new Error("Clearing composer files does not take more words.");
    }

    return { name: "clear-files" };
  }

  throw new Error(unknownActionVerb);
}

// The words after the verb: the directory, then the image ids to save.
function parseDownloadFilesAction(
  downloadWords: readonly string[],
): Extract<ChatAction, { name: "download-files" }> {
  const directory = parseActionWord(downloadWords[0]);
  const isDirectoryBlank = directory == null;

  if (isDirectoryBlank) {
    throw new Error("Pass the directory for the conversation files.");
  }

  const attachmentIds: string[] = [];

  for (const word of downloadWords.slice(1)) {
    const attachmentId = word.trim();
    const isAttachmentIdBlank = attachmentId.length == 0;

    if (isAttachmentIdBlank) {
      throw new Error("Pass the directory for the conversation files.");
    }

    attachmentIds.push(attachmentId);
  }

  if (attachmentIds.length > 0) {
    return { name: "download-files", directory, attachmentIds };
  }

  return { name: "download-files", directory };
}

export async function runChatAction(page: ChromeTab, action: ChatAction) {
  switch (action.name) {
    case "delete-project":
      return await deleteProject(page, action.projectName);
    case "rename-conversation":
      return await renameConversation(
        page,
        action.conversationId,
        action.nextTitle,
      );
    case "archive-conversation":
      return await archiveConversation(page, action.conversationId);
    case "move-conversation":
      return await moveConversation(
        page,
        action.conversationId,
        action.projectName,
      );
    case "list-loose":
      return await listLooseConversations(page);
    case "search-history":
      return await searchConversationHistory(page, action.query);
    case "list-tasks":
      return await listScheduledTasks(page);
    case "create-task":
      return await askChatGptToScheduleTask(
        page,
        action.title,
        action.prompt,
        action.when,
      );
    case "download-files": {
      // Any ChatGPT tab can read a named chat, so the open tab does not have to show it.
      const conversationId = await findSavedConversationId(
        page,
        action.conversation,
      );
      const filesRequest: ConversationFilesRequest = {
        conversationId,
        directory: action.directory,
      };

      if (action.attachmentIds != null) {
        filesRequest.attachmentIds = action.attachmentIds;
      }

      return await downloadConversationFiles(page, filesRequest);
    }
    case "wait-images":
      return await waitForGeneratedImages(page, action.imageCount);
    case "rewind": {
      const replacement = action.replacement;
      const hasReplacement = replacement != null && replacement.length > 0;

      if (hasReplacement) {
        return await rewindLastPrompt(page, replacement);
      }

      return await rewindLastPrompt(page);
    }
    case "live-status":
      return await getLivePageStatus(page);
    case "turn-on-connector":
      return await turnOnChatConnector(page, action.connectorName);
    case "setup-connector":
      throw new Error(
        "Pass --provider claude or --provider grok to add a connector.",
      );
    case "clear-files":
      return await clearComposerFiles(page);
  }
}

function joinActionWords(words: readonly string[]): string {
  return words.join(" ").trim();
}

function parseActionWord(word: string | undefined): string | null {
  if (word == null) {
    return null;
  }

  const trimmedWord = word.trim();
  const isWordBlank = trimmedWord.length == 0;

  if (isWordBlank) {
    return null;
  }

  return trimmedWord;
}
