// Lists, creates, renames, files, and deletes ChatGPT projects.
// A dry run prints the matches and moves nothing. Delete confirms on the projects page.
// Ctrl+C while chats are moved quits after the chat being moved.

import { readChromeAddress } from "@/background-chrome/chrome-address.ts";
import { callBackgroundChrome } from "@/background-chrome/send-call.ts";
import { getSettings } from "@/cli/settings.ts";
import { removeTerminalControls } from "@/common/terminal-controls.ts";
import {
  type ChatMove,
  type ChatProject,
  DEFAULT_CHAT_SCROLLS,
  type ProjectAction,
  type ProjectReport,
  type SkippedChat,
} from "@/providers/chatgpt/projects/action.ts";
import { describeProjectReport } from "@/providers/chatgpt/projects/report.ts";
import { requireChatGptCommand } from "@/providers/sites/site-by-name.ts";
import type { CliOptionValues } from "../parse-args.ts";
import {
  parseProjectDeleteWords,
  runChatActionCommand,
} from "./chat-actions.ts";

export async function runProjects(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  requireChatGptCommand("Projects", flags.provider);

  const deleteWords = parseProjectDeleteWords(positionals);

  if (deleteWords != null) {
    await runChatActionCommand(flags, deleteWords);
    return;
  }

  const scrolls = readScrollCount(flags.scrolls);
  const action = parseProjectCommand(
    positionals,
    flags.dryRun == true,
    scrolls,
  );
  const settings = await getSettings(flags);
  const willMoveChats = action.name == "file" && action.dryRun == false;

  if (willMoveChats) {
    process.once("SIGINT", quitWhileMovingChats);
  }

  const chromeAnswer = await callBackgroundChrome({
    kind: "projects",
    address: readChromeAddress(settings),
    action,
  });

  const projectReport = parseProjectReport(chromeAnswer.unparsedAnswer);

  if (flags.asJson) {
    console.log(JSON.stringify(projectReport, null, 2));
    return;
  }

  process.stdout.write(
    removeTerminalControls(describeProjectReport(projectReport)),
  );
}

// Quitting closes the socket, and the background process stops before the next
// move.
function quitWhileMovingChats(): void {
  process.stderr.write(
    "Pausing. The chat being moved finishes, then filing stops. Run it again to continue.\n",
  );
  process.exit(130);
}

export function readScrollCount(scrollFlag: string | undefined): number {
  const isScrollFlagBlank = scrollFlag == null || scrollFlag.length == 0;

  if (isScrollFlagBlank) {
    return DEFAULT_CHAT_SCROLLS;
  }

  const scrolls = Number(scrollFlag);
  const isWholeNumber = Number.isInteger(scrolls) && scrolls > 0;

  if (isWholeNumber == false) {
    throw new Error("Pass the number of scrolls as a whole number.");
  }

  return scrolls;
}

export function parseProjectCommand(
  positionals: readonly string[],
  dryRun: boolean,
  scrolls = DEFAULT_CHAT_SCROLLS,
): ProjectAction {
  const verb = positionals[0];

  if (verb == null || verb == "list") {
    if (positionals.length > 1) {
      throw new Error("Use list, create, rename, or file.");
    }

    return { name: "list", dryRun: false };
  }

  if (verb == "create") {
    const project = positionals.slice(1).join(" ").trim();

    if (project.length == 0) {
      throw new Error("Pass the project name.");
    }

    return { name: "create", project, dryRun: false };
  }

  if (verb == "rename") {
    if (positionals.length != 3) {
      throw new Error("Pass the project name and the new name.");
    }

    const project = positionals[1]?.trim() ?? "";
    const nextName = positionals[2]?.trim() ?? "";

    if (project.length == 0 || nextName.length == 0) {
      throw new Error("Pass the project name and the new name.");
    }

    return { name: "rename", project, nextName, dryRun: false };
  }

  if (verb == "file") {
    const title = positionals.slice(1).join(" ").trim();
    const action: ProjectAction = { name: "file", dryRun, scrolls };

    if (title.length > 0) {
      action.title = title;
    }

    return action;
  }

  throw new Error("Use list, create, rename, or file.");
}

function parseProjectReport(unparsedReport: unknown): ProjectReport {
  if (typeof unparsedReport != "object" || unparsedReport == null) {
    throw new Error(
      "Background Chrome process returned an unexpected project report.",
    );
  }

  const projects = Reflect.get(unparsedReport, "projects");
  const matches = Reflect.get(unparsedReport, "matches");
  const skipped = Reflect.get(unparsedReport, "skipped");
  const moved = Reflect.get(unparsedReport, "moved");
  const unexpected =
    Array.isArray(projects) == false ||
    Array.isArray(matches) == false ||
    Array.isArray(skipped) == false ||
    Array.isArray(moved) == false;

  if (unexpected) {
    throw new Error(
      "Background Chrome process returned an unexpected project report.",
    );
  }

  const projectReport: ProjectReport = {
    projects: projects.map(parseProject),
    matches: matches.map(parseChatMove),
    skipped: skipped.map(parseSkippedChat),
    moved: moved.map(parseChatMove),
  };
  const notice = Reflect.get(unparsedReport, "notice");

  if (typeof notice == "string") {
    projectReport.notice = notice;
  }

  return projectReport;
}

function parseProject(unparsedProject: unknown): ChatProject {
  const id = requireField(unparsedProject, "id");
  const projectName = requireField(unparsedProject, "name");

  return { id, name: projectName };
}

function parseChatMove(unparsedMove: unknown): ChatMove {
  return {
    chatId: requireField(unparsedMove, "chatId"),
    title: requireField(unparsedMove, "title"),
    projectId: requireField(unparsedMove, "projectId"),
    projectName: requireField(unparsedMove, "projectName"),
  };
}

function parseSkippedChat(unparsedSkip: unknown): SkippedChat {
  return {
    chatId: requireField(unparsedSkip, "chatId"),
    title: requireField(unparsedSkip, "title"),
    reason: requireField(unparsedSkip, "reason"),
  };
}

function requireField(unparsedFields: unknown, key: string): string {
  if (typeof unparsedFields != "object" || unparsedFields == null) {
    throw new Error(
      "Background Chrome process returned an unexpected project report.",
    );
  }

  const field = Reflect.get(unparsedFields, key);

  if (typeof field != "string") {
    throw new Error(
      "Background Chrome process returned an unexpected project report.",
    );
  }

  return field;
}
