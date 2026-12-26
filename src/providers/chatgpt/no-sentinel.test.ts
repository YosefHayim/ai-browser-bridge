// The bridge sends to Dot by typing into the page's own message box and
// pressing Send, so the page passes its own anti-bot checks. No code that talks
// to ChatGPT or to Dot may call, copy or mention those checks. That is the
// provider folder, the chat folder that runs a Dot task, and the
// background-chrome folder that runs the Dot queue, with their subfolders.

import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const watchedFolders = [
  fileURLToPath(new URL("./", import.meta.url)),
  fileURLToPath(new URL("../../chat/", import.meta.url)),
  fileURLToPath(new URL("../../background-chrome/", import.meta.url)),
];

async function listSourceNames(folder: string): Promise<string[]> {
  const fileNames = await readdir(folder, { recursive: true });

  return fileNames.filter(function isSourceFile(fileName) {
    return fileName.endsWith(".ts") && fileName.endsWith(".test.ts") == false;
  });
}

async function listNamesThatMention(
  folder: string,
  mentions: (sourceWords: string) => boolean,
): Promise<string[]> {
  const sourceNames = await listSourceNames(folder);
  const mentioningNames: string[] = [];

  for (const sourceName of sourceNames) {
    const sourceWords = await readFile(`${folder}${sourceName}`, "utf8");

    if (mentions(sourceWords)) {
      mentioningNames.push(`${folder}${sourceName}`);
    }
  }

  return mentioningNames;
}

describe("the folders that talk to ChatGPT", () => {
  test("have no code that mentions the page's anti-bot sentinel", async () => {
    function mentionsSentinel(sourceWords: string): boolean {
      return sourceWords.toLowerCase().includes("sentinel");
    }

    for (const folder of watchedFolders) {
      const sourceNames = await listSourceNames(folder);

      expect(sourceNames.length).toBeGreaterThan(5);
      expect(await listNamesThatMention(folder, mentionsSentinel)).toEqual([]);
    }
  });

  test("never watch the page's requests or route them", async () => {
    const forbiddenCalls = ['page.on("request")', "page.route(", ".route("];

    function callsForbiddenApi(sourceWords: string): boolean {
      return forbiddenCalls.some(function isUsed(call) {
        return sourceWords.includes(call);
      });
    }

    for (const folder of watchedFolders) {
      expect(await listNamesThatMention(folder, callsForbiddenApi)).toEqual([]);
    }
  });
});
