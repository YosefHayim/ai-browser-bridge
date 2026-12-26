// Plans which loose chat goes to which project, then moves them one by one.
// A 429 or a pause stops the queue. Run the command again to continue the chats that are still loose.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type {
  ChatFiling,
  ChatProject,
  FileSkip,
  LooseChat,
} from "@/providers/chatgpt/projects/action.ts";
import { moveChat } from "@/providers/chatgpt/projects/api.ts";

interface FilePlan {
  matches: ChatFiling[];
  skipped: FileSkip[];
}

interface FileQueueReport {
  moved: ChatFiling[];
  stopped?: string;
}

export const fileGapMilliseconds = 15_000;
const minimumProjectNameLength = 3;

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
