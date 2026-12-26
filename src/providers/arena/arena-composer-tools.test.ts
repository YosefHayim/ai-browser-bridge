import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { AskTools } from "@/chat/ask-chatgpt.ts";
import { prepareArenaComposer } from "./arena-composer-tools.ts";

const searchTools: AskTools = {
  search: true,
  image: false,
  research: false,
};

describe("prepareArenaComposer", () => {
  test("leaves a Direct page on Text alone", async () => {
    let clicks = 0;
    const page = createIdleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "getArenaMode") {
          return "Direct" as never;
        }

        if (browserFunction.name == "getArenaModality") {
          return "Text" as never;
        }

        return "" as never;
      },
      async clickFirst() {
        clicks += 1;

        return true;
      },
    });

    await prepareArenaComposer(page, undefined);

    expect(clicks).toBe(0);
  });

  // The Mode menu shows only the page's own mode and Agent, so a Compare
  // page from --mode battle stays Compare.
  test("keeps the Compare mode the address opened", async () => {
    let clicks = 0;
    const page = createIdleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "getArenaMode") {
          return "Compare" as never;
        }

        if (browserFunction.name == "getArenaModality") {
          return "Text" as never;
        }

        return "" as never;
      },
      async clickFirst() {
        clicks += 1;

        return true;
      },
    });

    await prepareArenaComposer(page, undefined);

    expect(clicks).toBe(0);
  });

  test("names the Modality button when the page has none", async () => {
    const page = createIdleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "getArenaMode") {
          return "Direct" as never;
        }

        return "" as never;
      },
    });

    await expect(prepareArenaComposer(page, undefined)).rejects.toThrow(
      'Could not find the Arena Modality button (aria-label "Modality: ...").',
    );
  });

  test("opens modality and chooses Web Search", async () => {
    let opened = 0;
    let chosen = 0;
    let reads = 0;
    const page = createIdleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "getArenaMode") {
          return "Direct" as never;
        }

        if (browserFunction.name == "getArenaModality") {
          reads += 1;

          if (reads == 1) {
            return "Code" as never;
          }

          return "Web Search" as never;
        }

        if (browserFunction.name == "clickArenaModality") {
          chosen += 1;

          return true as never;
        }

        return "" as never;
      },
      async clickFirst() {
        opened += 1;

        return true;
      },
    });

    await prepareArenaComposer(page, searchTools);

    expect(opened).toBe(1);
    expect(chosen).toBe(1);
  });

  test("refuses search and image together", async () => {
    const page = createIdleTab();
    const both: AskTools = {
      search: true,
      image: true,
      research: false,
    };

    await expect(prepareArenaComposer(page, both)).rejects.toThrow(
      "Arena ask takes --search or --image, not both.",
    );
  });

  test("refuses a file that is not an image", async () => {
    const page = createIdleTab();
    const tools: AskTools = {
      search: false,
      image: false,
      research: false,
      filePaths: ["diagram.png", "notes.txt"],
    };

    await expect(prepareArenaComposer(page, tools)).rejects.toThrow(
      "Arena file control accepts a png, jpg, or webp image.",
    );
  });
});
