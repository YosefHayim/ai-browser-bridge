// Prints the answer a Chrome hold returned.
// JSON is for scripts. A list prints one line each, and an empty answer prints Done.
// Page text can hold terminal control codes, so the human form drops them.

import { removeTerminalControls } from "@/common/terminal-controls.ts";

export function describeHoldAnswer(
  heldMessage: unknown,
  isForScripts: boolean,
): string {
  if (isForScripts) {
    return getHeldLines(heldMessage);
  }

  return removeTerminalControls(describeHeldMessage(heldMessage));
}

function describeHeldMessage(heldMessage: unknown): string {
  if (heldMessage == null) {
    return "Done.\n";
  }

  if (Array.isArray(heldMessage)) {
    if (heldMessage.length == 0) {
      return "None.\n";
    }

    const lines: string[] = [];

    for (const listed of heldMessage) {
      lines.push(describeHoldLine(listed));
    }

    return `${lines.join("\n")}\n`;
  }

  if (typeof heldMessage == "string") {
    return `${heldMessage}\n`;
  }

  if (typeof heldMessage == "number") {
    return `${String(heldMessage)}\n`;
  }

  return getHeldLines(heldMessage);
}

function describeHoldLine(listed: unknown): string {
  if (typeof listed != "object" || listed == null) {
    return String(listed);
  }

  const title = Reflect.get(listed, "title");
  const id = Reflect.get(listed, "id");
  const hasIdAndTitle = typeof id == "string" && typeof title == "string";

  if (hasIdAndTitle) {
    return `${id}\t${title}`;
  }

  if (typeof title == "string") {
    return title;
  }

  if (typeof id == "string") {
    return id;
  }

  return JSON.stringify(listed);
}

function getHeldLines(heldMessage: unknown): string {
  return `${JSON.stringify(heldMessage, null, 2)}\n`;
}
