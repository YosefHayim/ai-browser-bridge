// Prints the turns of a conversation on any site.
// Pass a conversation id or title to open that thread first.
// --last and --out work on every site, from the turns the page shows.
// --markdown, and --last, --out, and --json on ChatGPT, read ChatGPT's saved markdown copy instead of the page.

import { resolve } from "node:path";
import type { ThreadCall } from "@/background-chrome/call.ts";
import { readChromeAddress } from "@/background-chrome/chrome-address.ts";
import { callBackgroundChrome } from "@/background-chrome/send-call.ts";
import { getSettings } from "@/cli/settings.ts";
import { writePrivateFile } from "@/common/private-file.ts";
import {
  removeControlCharacters,
  removeTerminalControls,
} from "@/common/terminal-controls.ts";
import {
  describePageThread,
  type PageTurn,
} from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { requireLastAnswer } from "@/providers/chatgpt/saved-conversation/turns.ts";
import {
  getSiteByName,
  requireChatGptCommand,
} from "@/providers/sites/site-by-name.ts";
import type { CliOptionValues } from "../parse-args.ts";

export async function runThread(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const settings = await getSettings(flags);
  const query = positionals.join(" ").trim();
  const isSavedCopyAsked =
    flags.last == true || flags.markdown == true || flags.out != null;

  if (flags.markdown == true) {
    requireChatGptCommand("thread --markdown", flags.provider);
  }

  const call: ThreadCall = {
    kind: "thread",
    address: readChromeAddress(settings, flags.provider),
  };

  if (query.length > 0) {
    call.query = query;
  }

  const site = getSiteByName(flags.provider);
  const isChatGptThread = site.id == "chatgpt";
  const isChatGptJson = flags.asJson && isChatGptThread;
  const isChatGptSavedCopy = isSavedCopyAsked && isChatGptThread;

  if (isChatGptSavedCopy || isChatGptJson) {
    call.readsSavedCopy = true;
  }

  const chromeAnswer = await callBackgroundChrome(call);
  const turns = parsePageTurns(chromeAnswer.unparsedAnswer);
  const threadWords = describeAskedTurns(flags, turns, site.label);

  if (flags.out != null) {
    const filePath = resolve(flags.out);

    await writePrivateFile(filePath, removeControlCharacters(threadWords));

    let savedPart = "thread";

    if (flags.last == true) {
      savedPart = "answer";
    }

    console.log(
      removeTerminalControls(`Saved the ${savedPart} to ${filePath}.`),
    );
    return;
  }

  process.stdout.write(removeTerminalControls(threadWords));
}

function describeAskedTurns(
  flags: CliOptionValues,
  turns: readonly PageTurn[],
  siteLabel: string,
): string {
  if (flags.last == true) {
    const lastAnswer = requireLastAnswer(turns, siteLabel);

    if (flags.asJson) {
      return `${JSON.stringify(lastAnswer, null, 2)}\n`;
    }

    const isStillReplying = lastAnswer.status == "replying";

    if (isStillReplying) {
      throw new Error(
        `${siteLabel} is still replying. Run this again when it is done.`,
      );
    }

    return `${lastAnswer.text}\n`;
  }

  if (flags.asJson) {
    return `${JSON.stringify(turns, null, 2)}\n`;
  }

  return describePageThread(turns);
}

function parsePageTurns(unparsedTurns: unknown): PageTurn[] {
  if (Array.isArray(unparsedTurns) == false) {
    throw new Error("Background Chrome process returned an unexpected thread.");
  }

  const turns: PageTurn[] = [];

  for (const unparsedTurn of unparsedTurns) {
    if (typeof unparsedTurn != "object" || unparsedTurn == null) {
      throw new Error(
        "Background Chrome process returned an unexpected thread.",
      );
    }

    const speaker = Reflect.get(unparsedTurn, "speaker");
    const turnWords = Reflect.get(unparsedTurn, "text");
    const answerStatus: unknown = Reflect.get(unparsedTurn, "status");

    if (typeof speaker != "string" || typeof turnWords != "string") {
      throw new Error(
        "Background Chrome process returned an unexpected thread.",
      );
    }

    const turn: PageTurn = { speaker, text: turnWords };

    switch (answerStatus) {
      case undefined:
      case null:
        break;
      case "replying":
      case "done":
        turn.status = answerStatus;
        break;
      case "failed": {
        const failedReply: unknown = Reflect.get(unparsedTurn, "error");

        if (typeof failedReply != "string") {
          throw new Error(
            "Background Chrome process returned an unexpected thread.",
          );
        }

        turn.status = "failed";
        turn.error = failedReply;
        break;
      }
      default:
        throw new Error(
          "Background Chrome process returned an unexpected thread.",
        );
    }

    turns.push(turn);
  }

  return turns;
}
