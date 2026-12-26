// The shapes of a ChatGPT project action, what it works on, and what it reports.

export interface ChatProject {
  id: string;
  name: string;
}

export interface LooseChat {
  id: string;
  title: string;
}

export interface ChatMove {
  chatId: string;
  title: string;
  projectId: string;
  projectName: string;
}

export interface SkippedChat {
  chatId: string;
  title: string;
  reason: string;
}

export interface ProjectEdit {
  name: "list" | "create" | "rename";
  project?: string;
  nextName?: string;
  dryRun: boolean;
}

export interface MoveChatsAction {
  name: "file";
  title?: string;
  dryRun: boolean;
  scrolls: number;
}

export type ProjectAction = ProjectEdit | MoveChatsAction;

export interface ProjectReport {
  projects: ChatProject[];
  matches: ChatMove[];
  skipped: SkippedChat[];
  moved: ChatMove[];
  notice?: string;
}

// Each scroll asks for the next screen of chats. ChatGPT's total grows by
// about one page, so a full page means the rest are still unloaded.
export const DEFAULT_CHAT_SCROLLS = 80;
