// Prints the answer a background Chrome process returned.
// JSON is for scripts. A list prints one line each, and an empty answer prints Done.
// Page text can hold terminal control codes, so the human form drops them.

import { removeTerminalControls } from "@/common/terminal-controls.ts";

export function describeAnswer(
  unparsedAnswer: unknown,
  isForScripts: boolean,
): string {
  if (isForScripts) {
    return getJsonLines(unparsedAnswer);
  }

  return removeTerminalControls(describePlainAnswer(unparsedAnswer));
}

function describePlainAnswer(unparsedAnswer: unknown): string {
  if (unparsedAnswer == null) {
    return "Done.\n";
  }

  if (Array.isArray(unparsedAnswer)) {
    if (unparsedAnswer.length == 0) {
      return "None.\n";
    }

    const lines: string[] = [];

    for (const listed of unparsedAnswer) {
      lines.push(describeAnswerLine(listed));
    }

    return `${lines.join("\n")}\n`;
  }

  if (typeof unparsedAnswer == "string") {
    return `${unparsedAnswer}\n`;
  }

  if (typeof unparsedAnswer == "number") {
    return `${String(unparsedAnswer)}\n`;
  }

  return getJsonLines(unparsedAnswer);
}

function describeAnswerLine(listed: unknown): string {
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

function getJsonLines(unparsedAnswer: unknown): string {
  return `${JSON.stringify(unparsedAnswer, null, 2)}\n`;
}
