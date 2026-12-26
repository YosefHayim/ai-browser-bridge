// Saves each ask-many answer as <label>.md in the --out folder, after checking
// that every label is safe as a file name.

import type { Stats } from "node:fs";
import { lstat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { getErrorReason } from "@/common/error-reason.ts";
import { writePrivateFile } from "@/common/private-file.ts";
import { createPrivateFolder } from "@/common/private-folder.ts";
import { removeControlCharacters } from "@/common/terminal-controls.ts";
import type { AskManyAnswer } from "./ask-tasks.ts";
import type { AskManyTask } from "./load-tasks.ts";

// What prints for a task whose answer was saved in a folder.
interface SavedAnswerSummary {
  label: string;
  provider: string;
  ok: boolean;
  file?: string;
  reply?: string;
  conversationUrl?: string;
  error?: string;
}

// --out is the folder that holds one file per answer. --detach has no answer to save.
export function readAnswerFolder(
  outFlag: string | undefined,
  isDetached: boolean,
): string | null {
  if (outFlag == null) {
    return null;
  }

  if (isDetached) {
    throw new Error(
      "ask-many --out saves replies, and --detach does not wait for them. Use one or the other.",
    );
  }

  return resolve(outFlag);
}

// The labels become file names, so they are checked before anything is sent.
export async function prepareAnswerFolder(
  tasks: readonly AskManyTask[],
  answerFolder: string,
): Promise<void> {
  checkAnswerLabels(tasks);

  await createPrivateFolder(answerFolder);
  await refuseLabelsNamingFolders(tasks, answerFolder);
}

// Letters (with their accent marks) and digits of any language, spaces, - and _, up to 100 characters.
const answerLabelPattern = /^[\p{L}\p{M}\p{N} _-]{1,100}$/u;
// Windows cannot create a file with one of these names, with or without ".md".
const windowsReservedNamePattern = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/;
// Most disks allow 255 bytes in a file name. This leaves room for ".md" and the
// temporary ".<id>.partial" ending the private-file helper adds while it writes.
const largestLabelBytes = 200;

// The file name a label makes: <label>.md, without the spaces around the label.
function getAnswerFileName(label: string): string {
  return `${label.trim()}.md`;
}

// With --out, each task needs its own label that is safe as a file name.
export function checkAnswerLabels(tasks: readonly AskManyTask[]): void {
  const seenLabels = new Set<string>();
  let taskNumber = 0;

  for (const task of tasks) {
    taskNumber += 1;

    const label = task.label;

    if (label == null) {
      throw new Error(
        `ask-many --out needs a "label" on every task. Task ${taskNumber} has none. Nothing was sent.`,
      );
    }

    const trimmedLabel = label.trim();
    const isAllowedLabel = answerLabelPattern.test(trimmedLabel);

    const labelBytes = new TextEncoder().encode(trimmedLabel).length;
    const isLabelTooLong = labelBytes > largestLabelBytes;

    if (!isAllowedLabel || isLabelTooLong) {
      throw new Error(
        `ask-many --out label "${label}" on task ${taskNumber} cannot be a file name. Use 1 to 100 letters, digits, spaces, - or _, at most ${largestLabelBytes} bytes. Nothing was sent.`,
      );
    }

    // A case-insensitive disk keeps "A.md" and "a.md" as one file, and some
    // disks store the same letter in two Unicode forms.
    const labelKey = trimmedLabel.normalize("NFC").toLowerCase();
    // Windows also reserves "COM¹" and the like, which NFKC turns into "com1".
    const isReservedName = windowsReservedNamePattern.test(
      labelKey.normalize("NFKC"),
    );

    if (isReservedName) {
      throw new Error(
        `ask-many --out label "${label}" on task ${taskNumber} is a name Windows reserves. Pick another. Nothing was sent.`,
      );
    }

    const isRepeated = seenLabels.has(labelKey);

    if (isRepeated) {
      throw new Error(
        `ask-many --out label "${label}" is used twice (task ${taskNumber}). Each label becomes one file. Nothing was sent.`,
      );
    }

    seenLabels.add(labelKey);
  }
}

// An existing file is overwritten, but a folder in its place cannot be.
async function refuseLabelsNamingFolders(
  tasks: readonly AskManyTask[],
  answerFolder: string,
): Promise<void> {
  for (const task of tasks) {
    const fileName = getAnswerFileName(task.label ?? "");
    let existingPath: Stats | null = null;

    try {
      existingPath = await lstat(join(answerFolder, fileName));
    } catch {
      continue;
    }

    if (existingPath.isDirectory()) {
      throw new Error(
        `ask-many --out cannot save ${fileName}: a folder with that name is in ${answerFolder}. Nothing was sent.`,
      );
    }
  }
}

// Each reply goes to <folder>/<label>.md. The summary names the file instead of
// holding the reply, so a long list never floods the terminal.
export async function saveAnswersInFolder(
  tasks: readonly AskManyTask[],
  answers: readonly AskManyAnswer[],
  answerFolder: string,
): Promise<SavedAnswerSummary[]> {
  const summaries: SavedAnswerSummary[] = [];

  for (const [taskIndex, answer] of answers.entries()) {
    const label = tasks[taskIndex]?.label ?? "";

    summaries.push(await saveAnswerInFolder(label, answer, answerFolder));
  }

  return summaries;
}

export async function saveAnswerInFolder(
  label: string,
  answer: AskManyAnswer,
  answerFolder: string,
): Promise<SavedAnswerSummary> {
  let isSaved = answer.ok;
  let saveFailure: string | undefined;
  let filePath: string | undefined;
  let unsavedReply: string | undefined;

  if (answer.reply != null) {
    filePath = join(answerFolder, getAnswerFileName(label));

    try {
      await writePrivateFile(
        filePath,
        `${removeControlCharacters(answer.reply)}\n`,
      );
    } catch (error: unknown) {
      isSaved = false;
      filePath = undefined;
      unsavedReply = answer.reply;
      saveFailure = `Could not save the reply: ${getErrorReason(error)}`;
    }
  }

  const summary: SavedAnswerSummary = {
    label,
    provider: answer.provider,
    ok: isSaved,
  };

  if (filePath != null) {
    summary.file = filePath;
  }

  // A reply that could not be saved stays in the summary, so it is not lost.
  if (unsavedReply != null) {
    summary.reply = unsavedReply;
  }

  if (answer.conversationUrl != null) {
    summary.conversationUrl = answer.conversationUrl;
  }

  if (saveFailure != null) {
    summary.error = saveFailure;
  }

  if (saveFailure == null && answer.error != null) {
    summary.error = answer.error;
  }

  return summary;
}
