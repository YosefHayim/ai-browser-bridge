import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { AskTools } from "@/chat/ask-chatgpt.ts";
import { chooseDuckTools } from "./duck-composer-tools.ts";

const searchTools: AskTools = {
  search: true,
  image: false,
  research: false,
};

describe("chooseDuckTools", () => {
  test("leaves Web Search alone when its chip is already on", async () => {
    let clicks = 0;
    const page = createIdleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "clickDuckTool") {
          clicks += 1;
        }

        return "on" as never;
      },
      async clickFirst() {
        clicks += 1;

        return true;
      },
    });

    await chooseDuckTools(page, searchTools);

    expect(clicks).toBe(0);
  });

  test("opens Tools and clicks Web Search", async () => {
    let clicks = 0;
    const page = createIdleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "clickDuckTool") {
          clicks += 1;

          return true as never;
        }

        if (clicks == 0) {
          return "missing" as never;
        }

        return "on" as never;
      },
      async clickFirst() {
        return true;
      },
    });

    await chooseDuckTools(page, searchTools);

    expect(clicks).toBe(1);
  });

  test("refuses search and image together", async () => {
    const page = createIdleTab();
    const both: AskTools = {
      search: true,
      image: true,
      research: false,
    };

    await expect(chooseDuckTools(page, both)).rejects.toThrow(
      "Duck.ai ask takes --search or --image, not both.",
    );
  });
});
