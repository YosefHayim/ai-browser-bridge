// Turns the words after "bridge design" into one design operation.

import {
  DESIGN_FORMATS,
  type DesignAction,
  type DesignFormat,
  type DesignTurn,
} from "@/providers/design/action.ts";
import { parsePathSegment } from "@/providers/shared/conversation-url.ts";

const MOVED_NOTICE =
  "Claude Design moved into Claude on December 14, 2026, so this command is gone.";

// The commands of the closed claude.ai/design site, and what to do instead.
const REPLACED_COMMANDS: Record<string, string> = {
  "list-projects": "Use bridge design list.",
  "choose-model":
    "Pass --model and --reasoning to bridge design create or send.",
  "put-files": "Pass --file to bridge design create or send.",
  "download-zip": "Use bridge design export <design> zip <folder>.",
  "download-files": "Use bridge design export <design> zip <folder>.",
  "list-files": "Use bridge design export <design> zip <folder>.",
  "delete-files": "Ask for the change with bridge design send.",
  conversation: "Use bridge design open <design> to see its chat.",
  "new-conversation": "Each design now has one chat. Use bridge design send.",
  "open-conversation": "Each design now has one chat. Use bridge design open.",
  "rename-conversation": "Rename the chat in Claude.",
  status: "Use bridge design list.",
  catalog: "Choose a design system in Claude.",
  "design-systems": "Choose a design system in Claude.",
  "rename-project": "Rename the design in Claude.",
  duplicate: "Copy the design in Claude.",
  star: "Do it in Claude.",
  unstar: "Do it in Claude.",
  "delete-project": "Delete the design in Claude.",
  share: "Share the design in Claude.",
};

export function parseDesignAction(
  words: readonly string[],
  turn: DesignTurn,
): DesignAction {
  const [actionName = "", ...actionWords] = words;

  switch (actionName) {
    case "list":
      return parseList(actionWords);
    case "create":
      return parseCreate(actionWords, turn);
    case "send":
      return parseSend(actionWords, turn);
    case "open":
      return { name: "open", designId: parseDesignId(actionWords[0]) };
    case "export":
      return parseExport(actionWords);
    default:
      throw createUnknownActionError(actionName);
  }
}

function parseList(actionWords: readonly string[]): DesignAction {
  if (actionWords.length > 0) {
    throw new Error(
      "bridge design list takes no words. It shows every design.",
    );
  }

  return { name: "list" };
}

function parseCreate(
  actionWords: readonly string[],
  turn: DesignTurn,
): DesignAction {
  const prompt = actionWords.join(" ").trim();

  if (prompt.length == 0) {
    throw new Error("Say what to design: bridge design create <prompt>.");
  }

  return { name: "create", prompt, turn };
}

function parseSend(
  actionWords: readonly string[],
  turn: DesignTurn,
): DesignAction {
  const designId = parseDesignId(actionWords[0]);
  const message = actionWords.slice(1).join(" ").trim();

  if (message.length == 0) {
    throw new Error(
      "Say what to change: bridge design send <design> <message>.",
    );
  }

  return { name: "send", designId, message, turn };
}

function parseExport(actionWords: readonly string[]): DesignAction {
  const designId = parseDesignId(actionWords[0]);
  const format = parseFormat(actionWords[1]);
  const directory = actionWords.slice(2).join(" ").trim();

  if (directory.length == 0) {
    throw new Error(
      "Pass a folder: bridge design export <design> <format> <folder>.",
    );
  }

  return { name: "export", designId, format, directory };
}

function parseFormat(formatWord: string | undefined): DesignFormat {
  for (const format of DESIGN_FORMATS) {
    if (format == formatWord?.toLowerCase()) {
      return format;
    }
  }

  throw new Error(`Pass a format: ${DESIGN_FORMATS.join(", ")}.`);
}

// A design is named by its id or by its link, https://claude.ai/artifact/<id>.
function parseDesignId(designWord: string | undefined): string {
  const design = designWord?.trim() ?? "";

  if (design.length == 0) {
    throw new Error(
      "Pass a design id or link. Run bridge design list to see them.",
    );
  }

  return parsePathSegment(design, "/artifact/") ?? design;
}

function createUnknownActionError(actionName: string): Error {
  const isReplaced = Object.hasOwn(REPLACED_COMMANDS, actionName);

  if (isReplaced) {
    return new Error(`${MOVED_NOTICE} ${REPLACED_COMMANDS[actionName]}`);
  }

  return new Error("Use bridge design list, create, send, open, or export.");
}
