// Prints the turns on the open ChatGPT page.
// Pass a conversation id or title to open that thread first.

import { callThroughChromeHold, type HoldCall } from "@/browser/chrome-hold.ts";
import {
  formatPageThread,
  type PageTurn,
} from "@/providers/chatgpt/page-thread.ts";
import { readSettings } from "@/settings.ts";
import { readHoldAddress } from "../fresh-hold.ts";
import type { CliOptionValues } from "../parse-args.ts";

export async function runThread(
  flags: CliOptionValues,
  positionals: readonly string[],
): Promise<void> {
  const settings = await readSettings(flags);
  const query = positionals.join(" ").trim();
  const call: HoldCall = {
    kind: "thread",
    address: readHoldAddress(settings, flags.provider),
  };

  if (query.length > 0) call.query = query;

  const outcome = await callThroughChromeHold(call);
  const turns = readPageTurns(outcome.body);

  if (flags.asJson) {
    console.log(JSON.stringify(turns, null, 2));
    return;
  }

  process.stdout.write(formatPageThread(turns));
}

function readPageTurns(value: unknown): PageTurn[] {
  if (Array.isArray(value) == false) {
    throw new Error("Chrome hold returned an unexpected thread.");
  }

  const turns: PageTurn[] = [];

  for (const item of value) {
    if (typeof item != "object" || item == null) {
      throw new Error("Chrome hold returned an unexpected thread.");
    }

    const speaker = Reflect.get(item, "speaker");
    const text = Reflect.get(item, "text");

    if (typeof speaker != "string" || typeof text != "string") {
      throw new Error("Chrome hold returned an unexpected thread.");
    }

    turns.push({ speaker, text });
  }

  return turns;
}
