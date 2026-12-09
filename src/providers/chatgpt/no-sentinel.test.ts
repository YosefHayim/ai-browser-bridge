// The bridge sends to Dot by typing into the page's own message box and
// pressing Send, so the page passes its own anti-bot checks. No code for a
// provider may call, copy or mention those checks.

import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

describe("the ChatGPT provider folder", () => {
  test("has no code that mentions the page's anti-bot sentinel", async () => {
    const folder = fileURLToPath(new URL("./", import.meta.url));
    const fileNames = await readdir(folder);
    const sourceNames = fileNames.filter(function isSourceFile(fileName) {
      return fileName.endsWith(".ts") && fileName.endsWith(".test.ts") == false;
    });
    const mentioningNames: string[] = [];

    for (const sourceName of sourceNames) {
      const sourceWords = await readFile(`${folder}${sourceName}`, "utf8");

      if (sourceWords.toLowerCase().includes("sentinel")) {
        mentioningNames.push(sourceName);
      }
    }

    expect(sourceNames.length).toBeGreaterThan(10);
    expect(mentioningNames).toEqual([]);
  });

  test("never watches the page's requests or routes them", async () => {
    const folder = fileURLToPath(new URL("./", import.meta.url));
    const fileNames = await readdir(folder);
    const forbiddenCalls = ['page.on("request")', "page.route(", ".route("];
    const callingNames: string[] = [];

    for (const fileName of fileNames) {
      if (fileName.endsWith(".ts") == false) continue;
      if (fileName.endsWith(".test.ts")) continue;

      const sourceWords = await readFile(`${folder}${fileName}`, "utf8");
      const hasForbiddenCall = forbiddenCalls.some(function isUsed(call) {
        return sourceWords.includes(call);
      });

      if (hasForbiddenCall) callingNames.push(fileName);
    }

    expect(callingNames).toEqual([]);
  });
});
