// Prints the turns on the open ChatGPT page.
// Pass a conversation id or title to open that thread first.

import {
  callThroughChromeHold,
  type HoldCall,
} from "@/chrome-hold/chrome-hold.ts";
import { pickHoldAddress } from "@/chrome-hold/fresh-hold.ts";
import { getSettings } from "@/cli/settings.ts";
import { removeTerminalControls } from "@/common/terminal-controls.ts";
import {
  describePageThread,
  type PageTurn,
} from "@/providers/chatgpt/chatgpt-page-thread.ts";
import type { CliOptionValues } from "../parse-args.ts";

export async function runThread(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const settings = await getSettings(flags);
  const query = positionals.join(" ").trim();
  const call: HoldCall = {
    kind: "thread",
    address: pickHoldAddress(settings, flags.provider),
  };

  if (query.length > 0) call.query = query;

  const holdAnswer = await callThroughChromeHold(call);
  const turns = pickPageTurns(holdAnswer.heldMessage);

  if (flags.asJson) {
    console.log(JSON.stringify(turns, null, 2));
    return;
  }

  process.stdout.write(removeTerminalControls(describePageThread(turns)));
}

function pickPageTurns(heldTurns: unknown): PageTurn[] {
  if (Array.isArray(heldTurns) == false) {
    throw new Error("Chrome hold returned an unexpected thread.");
  }

  const turns: PageTurn[] = [];

  for (const heldTurn of heldTurns) {
    if (typeof heldTurn != "object" || heldTurn == null) {
      throw new Error("Chrome hold returned an unexpected thread.");
    }

    const speaker = Reflect.get(heldTurn, "speaker");
    const turnWords = Reflect.get(heldTurn, "text");

    if (typeof speaker != "string" || typeof turnWords != "string") {
      throw new Error("Chrome hold returned an unexpected thread.");
    }

    turns.push({ speaker, text: turnWords });
  }

  return turns;
}
