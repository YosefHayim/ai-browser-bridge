import { describe, expect, test } from "vitest";
import type { AskTools } from "@/chat/ask-chatgpt.ts";
import { createIdleTab } from "@/providers/chatgpt/idle-tab.ts";
import { deepseek } from "./deepseek.ts";

const tools: AskTools = {
  search: true,
  image: false,
  research: false,
};

describe("chooseDeepSeekTools", () => {
  test("leaves Search alone when it is already on", async () => {
    var clicks = 0;
    const page = createIdleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "clickDeepSeekToggle") {
          clicks += 1;
          return true as never;
        }

        return "on" as never;
      },
    });

    await deepseek.chooseTools(page, tools);

    expect(clicks).toBe(0);
  });

  test("clicks Search and checks that it turned on", async () => {
    var clicks = 0;
    const page = createIdleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "clickDeepSeekToggle") {
          clicks += 1;
          return true as never;
        }

        if (clicks == 0) return "off" as never;

        return "on" as never;
      },
    });

    await deepseek.chooseTools(page, tools);

    expect(clicks).toBe(1);
  });
});
