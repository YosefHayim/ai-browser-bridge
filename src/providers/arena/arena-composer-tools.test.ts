import { describe, expect, test } from "vitest";
import type { AskTools } from "@/chat/ask-chatgpt.ts";
import { createIdleTab } from "@/providers/chatgpt/idle-tab.ts";
import { prepareArenaComposer } from "./arena-composer-tools.ts";

const searchTools: AskTools = {
  search: true,
  image: false,
  research: false,
};

describe("prepareArenaComposer", () => {
  test("leaves Chat and Text alone", async () => {
    var clicks = 0;
    const page = createIdleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "getArenaMode") return "Chat" as never;
        if (browserFunction.name == "getArenaModality") return "Text" as never;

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

  test("opens modality and chooses Web Search", async () => {
    var opened = 0;
    var chosen = 0;
    var reads = 0;
    const page = createIdleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "getArenaMode") return "Chat" as never;

        if (browserFunction.name == "getArenaModality") {
          reads += 1;

          if (reads == 1) return "Code" as never;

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
